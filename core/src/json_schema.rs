//! A small JSON Schema checker for the MemoryPocket message files.
//!
//! It understands the keywords those files use: type, const, enum, properties,
//! required, additionalProperties, items, minimum, maximum, minLength, and
//! pattern. Any other keyword is an error, so a schema cannot silently skip a
//! rule this checker does not implement. Annotation keys (`title`,
//! `description`, `$schema`, `$id`, `$comment`) are ignored.

use regex::Regex;
use serde_json::{Map, Value};

/// Return `Ok(())` when `instance` matches `schema`.
pub fn validate_instance(schema: &Value, instance: &Value) -> Result<(), String> {
    match schema {
        Value::Bool(true) => Ok(()),
        Value::Bool(false) => Err("schema is false".into()),
        Value::Object(spec) => validate_object(spec, instance),
        _ => Err("schema must be an object or a boolean".into()),
    }
}

fn validate_object(spec: &Map<String, Value>, instance: &Value) -> Result<(), String> {
    for key in spec.keys() {
        if !is_known_keyword(key) {
            return Err(format!("unsupported schema keyword: {key}"));
        }
    }
    if let Some(expected) = spec.get("const") {
        if expected != instance {
            return Err(format!("expected const {expected}, got {instance}"));
        }
    }
    if let Some(choices) = spec.get("enum") {
        let list = choices
            .as_array()
            .ok_or_else(|| "enum must be an array".to_string())?;
        if !list.iter().any(|choice| choice == instance) {
            return Err(format!("{instance} is not in the enum"));
        }
    }
    if let Some(type_name) = spec.get("type") {
        check_type(type_name, instance)?;
    }
    if let Some(min) = spec.get("minLength") {
        let min = min
            .as_u64()
            .ok_or_else(|| "minLength must be an integer".to_string())? as usize;
        let text = instance
            .as_str()
            .ok_or_else(|| "minLength applies to strings".to_string())?;
        if text.chars().count() < min {
            return Err(format!("string shorter than {min}"));
        }
    }
    if let Some(pattern) = spec.get("pattern") {
        let pattern = pattern
            .as_str()
            .ok_or_else(|| "pattern must be a string".to_string())?;
        let text = instance
            .as_str()
            .ok_or_else(|| "pattern applies to strings".to_string())?;
        let re = Regex::new(pattern).map_err(|err| format!("bad pattern: {err}"))?;
        if !re.is_match(text) {
            return Err(format!("{text} does not match {pattern}"));
        }
    }
    if let Some(min) = spec.get("minimum") {
        let min = number(min, "minimum")?;
        let value = number(instance, "instance")?;
        if value < min {
            return Err(format!("{value} is below minimum {min}"));
        }
    }
    if let Some(max) = spec.get("maximum") {
        let max = number(max, "maximum")?;
        let value = number(instance, "instance")?;
        if value > max {
            return Err(format!("{value} is above maximum {max}"));
        }
    }
    if let Some(properties) = spec.get("properties") {
        let properties = properties
            .as_object()
            .ok_or_else(|| "properties must be an object".to_string())?;
        let object = instance
            .as_object()
            .ok_or_else(|| "properties apply to objects".to_string())?;
        if let Some(additional) = spec.get("additionalProperties") {
            match additional {
                Value::Bool(false) => {
                    for key in object.keys() {
                        if !properties.contains_key(key) {
                            return Err(format!("unexpected property {key}"));
                        }
                    }
                }
                Value::Bool(true) => {}
                _ => return Err("additionalProperties schema is not supported".into()),
            }
        }
        for (key, subschema) in properties {
            if let Some(value) = object.get(key) {
                validate_instance(subschema, value).map_err(|err| format!("{key}: {err}"))?;
            }
        }
    } else if matches!(spec.get("additionalProperties"), Some(Value::Bool(false))) {
        let object = instance
            .as_object()
            .ok_or_else(|| "additionalProperties applies to objects".to_string())?;
        if !object.is_empty() {
            return Err("unexpected properties".into());
        }
    }
    if let Some(required) = spec.get("required") {
        let required = required
            .as_array()
            .ok_or_else(|| "required must be an array".to_string())?;
        let object = instance
            .as_object()
            .ok_or_else(|| "required applies to objects".to_string())?;
        for name in required {
            let name = name
                .as_str()
                .ok_or_else(|| "required entries must be strings".to_string())?;
            if !object.contains_key(name) {
                return Err(format!("missing required property {name}"));
            }
        }
    }
    if let Some(items) = spec.get("items") {
        if !items.is_object() && !items.is_boolean() {
            return Err("tuple items are not supported".into());
        }
        let array = instance
            .as_array()
            .ok_or_else(|| "items applies to arrays".to_string())?;
        for (index, value) in array.iter().enumerate() {
            validate_instance(items, value).map_err(|err| format!("items[{index}]: {err}"))?;
        }
    }
    Ok(())
}

fn is_known_keyword(key: &str) -> bool {
    matches!(
        key,
        "type"
            | "const"
            | "enum"
            | "properties"
            | "required"
            | "additionalProperties"
            | "items"
            | "minimum"
            | "maximum"
            | "minLength"
            | "pattern"
            | "title"
            | "description"
            | "$schema"
            | "$id"
            | "$comment"
    )
}

fn check_type(type_name: &Value, instance: &Value) -> Result<(), String> {
    let names: Vec<&str> = match type_name {
        Value::String(name) => vec![name.as_str()],
        Value::Array(list) => {
            let mut names = Vec::new();
            for entry in list {
                let Some(name) = entry.as_str() else {
                    return Err("type entries must be strings".into());
                };
                names.push(name);
            }
            if names.is_empty() {
                return Err("type array is empty".into());
            }
            names
        }
        _ => return Err("type must be a string or an array of strings".into()),
    };
    if !names.iter().any(|name| matches_type(name, instance)) {
        return Err(format!("expected type {names:?}, got {instance}"));
    }
    Ok(())
}

fn matches_type(name: &str, instance: &Value) -> bool {
    match name {
        "object" => instance.is_object(),
        "array" => instance.is_array(),
        "string" => instance.is_string(),
        "boolean" => instance.is_boolean(),
        "null" => instance.is_null(),
        "number" => instance.is_number(),
        "integer" => instance.as_number().is_some_and(is_integer),
        _ => false,
    }
}

fn is_integer(number: &serde_json::Number) -> bool {
    if number.is_i64() || number.is_u64() {
        return true;
    }
    number
        .as_f64()
        .is_some_and(|value| value.is_finite() && value.fract() == 0.0)
}

fn number(value: &Value, label: &str) -> Result<f64, String> {
    value
        .as_f64()
        .filter(|value| value.is_finite())
        .ok_or_else(|| format!("{label} must be a finite number"))
}
