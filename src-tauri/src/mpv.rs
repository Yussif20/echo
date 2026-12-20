//! Minimal libmpv binding, loaded at run time with libloading so no import
//! library is needed at build time. Only the parts Echo uses.

use libloading::Library;
use serde_json::{Map, Value};
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::Path;

pub type Handle = *mut c_void;

// mpv_format
pub const FMT_STRING: i32 = 1;
pub const FMT_FLAG: i32 = 3;
pub const FMT_INT64: i32 = 4;
pub const FMT_DOUBLE: i32 = 5;
pub const FMT_NODE: i32 = 6;
pub const FMT_NODE_ARRAY: i32 = 7;
pub const FMT_NODE_MAP: i32 = 8;

// mpv_event_id
pub const EV_SHUTDOWN: i32 = 1;
pub const EV_LOG_MESSAGE: i32 = 2;
pub const EV_START_FILE: i32 = 6;
pub const EV_END_FILE: i32 = 7;
pub const EV_FILE_LOADED: i32 = 8;
pub const EV_PLAYBACK_RESTART: i32 = 21;
pub const EV_PROPERTY_CHANGE: i32 = 22;

#[repr(C)]
pub struct Event {
    pub event_id: i32,
    pub error: i32,
    pub reply_userdata: u64,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct EventProperty {
    pub name: *const c_char,
    pub format: i32,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct EventEndFile {
    pub reason: i32,
    pub error: i32,
}

#[repr(C)]
pub struct EventLog {
    pub prefix: *const c_char,
    pub level: *const c_char,
    pub text: *const c_char,
    pub log_level: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union NodeU {
    pub string: *mut c_char,
    pub flag: i32,
    pub int64: i64,
    pub double_: f64,
    pub list: *mut NodeList,
}

#[repr(C)]
pub struct Node {
    pub u: NodeU,
    pub format: i32,
}

#[repr(C)]
pub struct NodeList {
    pub num: i32,
    pub values: *mut Node,
    pub keys: *mut *mut c_char,
}

pub struct Mpv {
    _lib: Library,
    h: Handle,
    f_command: unsafe extern "C" fn(Handle, *mut *const c_char) -> i32,
    f_set_property_string: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> i32,
    f_get_property: unsafe extern "C" fn(Handle, *const c_char, i32, *mut c_void) -> i32,
    f_free_node_contents: unsafe extern "C" fn(*mut Node),
    f_observe_property: unsafe extern "C" fn(Handle, u64, *const c_char, i32) -> i32,
    f_wait_event: unsafe extern "C" fn(Handle, f64) -> *mut Event,
    f_error_string: unsafe extern "C" fn(i32) -> *const c_char,
}

// libmpv's client API is thread safe for one handle.
unsafe impl Send for Mpv {}
unsafe impl Sync for Mpv {}

fn cs(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap()
}

impl Mpv {
    /// Loads the DLL, creates a handle, applies `opts`, initializes.
    pub fn new(dll: &Path, opts: &[(&str, String)]) -> Result<Self, String> {
        unsafe {
            let lib = Library::new(dll).map_err(|e| format!("load {}: {e}", dll.display()))?;
            macro_rules! sym {
                ($n:literal) => {
                    *lib.get(concat!($n, "\0").as_bytes()).map_err(|e| format!("{}: {e}", $n))?
                };
            }
            let create: unsafe extern "C" fn() -> Handle = sym!("mpv_create");
            let set_option_string: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> i32 =
                sym!("mpv_set_option_string");
            let initialize: unsafe extern "C" fn(Handle) -> i32 = sym!("mpv_initialize");
            let request_log: unsafe extern "C" fn(Handle, *const c_char) -> i32 =
                sym!("mpv_request_log_messages");
            let m = Mpv {
                f_command: sym!("mpv_command"),
                f_set_property_string: sym!("mpv_set_property_string"),
                f_get_property: sym!("mpv_get_property"),
                f_free_node_contents: sym!("mpv_free_node_contents"),
                f_observe_property: sym!("mpv_observe_property"),
                f_wait_event: sym!("mpv_wait_event"),
                f_error_string: sym!("mpv_error_string"),
                h: create(),
                _lib: lib,
            };
            if m.h.is_null() {
                return Err("mpv_create failed".into());
            }
            for (k, v) in opts {
                let r = set_option_string(m.h, cs(k).as_ptr(), cs(v).as_ptr());
                if r < 0 {
                    return Err(format!("option {k}={v}: {}", m.err(r)));
                }
            }
            let r = initialize(m.h);
            if r < 0 {
                return Err(format!("mpv_initialize: {}", m.err(r)));
            }
            request_log(m.h, cs("warn").as_ptr());
            Ok(m)
        }
    }

    pub fn err(&self, code: i32) -> String {
        unsafe { CStr::from_ptr((self.f_error_string)(code)).to_string_lossy().into_owned() }
    }

    pub fn command(&self, args: &[String]) -> Result<(), String> {
        let owned: Vec<CString> = args.iter().map(|a| cs(a)).collect();
        let mut ptrs: Vec<*const c_char> = owned.iter().map(|c| c.as_ptr()).collect();
        ptrs.push(std::ptr::null());
        let r = unsafe { (self.f_command)(self.h, ptrs.as_mut_ptr()) };
        if r < 0 { Err(format!("{:?}: {}", args, self.err(r))) } else { Ok(()) }
    }

    pub fn set(&self, name: &str, value: &str) -> Result<(), String> {
        let r = unsafe { (self.f_set_property_string)(self.h, cs(name).as_ptr(), cs(value).as_ptr()) };
        if r < 0 { Err(format!("{name}={value}: {}", self.err(r))) } else { Ok(()) }
    }

    pub fn get(&self, name: &str) -> Result<Value, String> {
        unsafe {
            let mut n: Node = std::mem::zeroed();
            let r = (self.f_get_property)(self.h, cs(name).as_ptr(), FMT_NODE, &mut n as *mut Node as *mut c_void);
            if r < 0 {
                return Err(format!("{name}: {}", self.err(r)));
            }
            let v = node_to_json(&n);
            (self.f_free_node_contents)(&mut n);
            Ok(v)
        }
    }

    pub fn observe(&self, id: u64, name: &str) {
        unsafe { (self.f_observe_property)(self.h, id, cs(name).as_ptr(), FMT_NODE) };
    }

    /// Blocks up to `timeout` seconds. The pointer is valid until the next call.
    pub fn wait_event(&self, timeout: f64) -> &Event {
        unsafe { &*(self.f_wait_event)(self.h, timeout) }
    }
}

pub unsafe fn cstr(p: *const c_char) -> String {
    if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
}

pub unsafe fn node_to_json(n: &Node) -> Value {
    match n.format {
        FMT_STRING => Value::String(cstr(n.u.string)),
        FMT_FLAG => Value::Bool(n.u.flag != 0),
        FMT_INT64 => Value::from(n.u.int64),
        FMT_DOUBLE => serde_json::Number::from_f64(n.u.double_).map(Value::Number).unwrap_or(Value::Null),
        FMT_NODE_ARRAY | FMT_NODE_MAP => {
            let l = &*n.u.list;
            let vals = if l.num > 0 { std::slice::from_raw_parts(l.values, l.num as usize) } else { &[] };
            if n.format == FMT_NODE_ARRAY {
                Value::Array(vals.iter().map(|v| node_to_json(v)).collect())
            } else {
                let keys = std::slice::from_raw_parts(l.keys, l.num.max(0) as usize);
                let mut m = Map::new();
                for (k, v) in keys.iter().zip(vals) {
                    m.insert(cstr(*k), node_to_json(v));
                }
                Value::Object(m)
            }
        }
        _ => Value::Null,
    }
}
