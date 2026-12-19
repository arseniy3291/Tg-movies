use serde_json::{json, Value};
use std::{
    ffi::{c_char, CStr},
    ptr, slice,
};

fn string(row: &Value, keys: &[&str]) -> String {
    for key in keys {
        let value = &row[*key];
        if let Some(text) = value.as_str() {
            if !text.is_empty() {
                return text.to_owned();
            }
        } else if value.is_number() {
            return value.to_string();
        }
    }
    String::new()
}

fn encode(value: &str) -> String {
    let mut output = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            output.push(byte as char);
        } else {
            use std::fmt::Write;
            let _ = write!(output, "%{byte:02X}");
        }
    }
    output
}

fn request_path(request: &Value) -> Value {
    let query = &request["query"];
    let get = |key: &str| query[key].as_str().unwrap_or_default();
    let series = get("type") == "series";
    let rating = get("sort") == "rating";
    let page = get("page").parse::<i64>().unwrap_or(1).clamp(1, 10_000);
    let path = match request["path"].as_str() {
        Some("/api/popular") => {
            let kind = match (series, rating) {
                (true, true) => "TOP_250_TV_SHOWS",
                (true, false) => "POPULAR_SERIES",
                (false, true) => "TOP_250_MOVIES",
                (false, false) => "TOP_POPULAR_MOVIES",
            };
            format!("/api/v2.2/films/collections?type={kind}&page={page}")
        }
        Some("/api/discover") => {
            let order = if rating { "RATING" } else { "NUM_VOTE" };
            let kind = if series { "TV_SERIES" } else { "FILM" };
            let mut path =
                format!("/api/v2.2/films?order={order}&ratingFrom=6&type={kind}&page={page}");
            if !get("genre").is_empty() {
                path.push_str(&format!("&genres={}", encode(get("genre"))));
            }
            path
        }
        Some("/api/search") => {
            let title = get("q").trim();
            let genre = get("genre");
            let year = get("year");
            if genre.is_empty() && year.is_empty() {
                if title.is_empty() {
                    return Value::Null;
                }
                return json!(format!(
                    "/api/v2.1/films/search-by-keyword?keyword={}&page={page}",
                    encode(title)
                ));
            }
            let mut path = format!(
                "/api/v2.2/films?order=NUM_VOTE&page={page}&keyword={}",
                encode(title)
            );
            if !genre.is_empty() {
                path.push_str(&format!("&genres={}", encode(genre)));
            }
            if !year.is_empty() {
                let start = year.split('-').next().unwrap_or_default();
                let end = year.rsplit('-').next().unwrap_or_default();
                path.push_str(&format!(
                    "&yearFrom={}&yearTo={}",
                    encode(start),
                    encode(end)
                ));
            }
            path
        }
        _ => return Value::Null,
    };
    json!(path)
}

fn rating(text: &str) -> String {
    let Ok(value) = text.parse::<f64>() else {
        return String::new();
    };
    if !value.is_finite() || value <= 0.0 {
        return String::new();
    }
    format!("{value:.1}")
}

fn awaiting_rating(row: &Value) -> bool {
    !rating(&string(row, &["ratingAwait"])).is_empty() || string(row, &["rating"]).ends_with('%')
}

fn join(row: &Value, key: &str, limit: usize) -> String {
    row.as_array()
        .into_iter()
        .flatten()
        .take(limit)
        .filter_map(|row| row[key].as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

fn card(row: &Value) -> Option<Value> {
    let id = string(row, &["kinopoiskId", "filmId"]);
    let poster = string(row, &["posterUrlPreview", "posterUrl"]);
    if id.is_empty() || poster.is_empty() || poster.contains("no-poster") {
        return None;
    }
    let year = string(row, &["year"]);
    let genre = join(&row["genres"], "genre", 2);
    let kp = rating(&string(row, &["ratingKinopoisk", "rating"]));
    let imdb = rating(&string(row, &["ratingImdb"]));
    let info = [year.as_str(), genre.as_str()]
        .into_iter()
        .filter(|item| !item.is_empty())
        .collect::<Vec<_>>()
        .join(", ");
    Some(json!({
        "id": id, "provider": "kinopoisk",
        "title": string(row, &["nameRu", "nameOriginal", "nameEn"]),
        "originalTitle": string(row, &["nameOriginal", "nameEn"]),
        "poster": format!("/api/image?url={}", encode(&poster)),
        "year": year, "info": info,
        "rating": if kp.is_empty() { &imdb } else { &kp },
        "ratingKp": kp, "ratingImdb": imdb, "url": format!("/movie/{id}"),
        "releaseDate": string(row, &["releaseDate", "premiereDate", "premiereRu"]),
        "productionStatus": string(row, &["productionStatus"]),
        "awaitingRating": awaiting_rating(row)
    }))
}

fn catalogue(payload: &Value) -> Value {
    Value::Array(
        payload["items"]
            .as_array()
            .or_else(|| payload["films"].as_array())
            .into_iter()
            .flatten()
            .filter_map(card)
            .collect(),
    )
}

fn movie(id: &str, row: &Value, people: &Value) -> Value {
    let kp = rating(&string(row, &["ratingKinopoisk"]));
    let imdb = rating(&string(row, &["ratingImdb"]));
    let staff = |role, limit| {
        people
            .as_array()
            .into_iter()
            .flatten()
            .filter(|person| person["professionKey"].as_str() == Some(role))
            .take(limit)
            .map(|person| string(person, &["nameRu", "nameEn"]))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let length = row["filmLength"]
        .as_u64()
        .filter(|n| *n > 0)
        .map(|n| format!("{n} мин."))
        .unwrap_or_default();
    json!({
        "id": id, "provider": "kinopoisk", "url": format!("/movie/{id}"),
        "title": string(row, &["nameRu", "nameOriginal", "nameEn"]),
        "originalTitle": string(row, &["nameOriginal", "nameEn"]),
        "description": string(row, &["description", "shortDescription"]),
        "poster": format!("/api/image?url={}", encode(&string(row, &["posterUrl"]))),
        "year": string(row, &["year"]),
        "genre": join(&row["genres"], "genre", 20),
        "countries": join(&row["countries"], "country", 20),
        "rating": if kp.is_empty() { &imdb } else { &kp },
        "ratingKp": kp, "ratingImdb": imdb, "length": length,
        "releaseDate": string(row, &["releaseDate", "premiereDate", "premiereRu"]),
        "productionStatus": string(row, &["productionStatus"]),
        "awaitingRating": awaiting_rating(row),
        "directors": staff("DIRECTOR", 3), "actors": staff("ACTOR", 8), "videoSources": []
    })
}

#[repr(C)]
pub struct CatalogBuffer {
    data: *const u8,
    length: usize,
}

const INVALID: CatalogBuffer = CatalogBuffer {
    data: ptr::null(),
    length: 0,
};

fn serialize(output: Value) -> CatalogBuffer {
    let Ok(bytes) = serde_json::to_vec(&output) else {
        return INVALID;
    };
    let buffer = bytes.into_boxed_slice();
    let length = buffer.len();
    CatalogBuffer {
        data: Box::into_raw(buffer) as *const u8,
        length,
    }
}

unsafe fn parse(data: *const u8, length: usize) -> Option<Value> {
    if data.is_null() || length > 8 * 1024 * 1024 {
        return None;
    }
    serde_json::from_slice(slice::from_raw_parts(data, length)).ok()
}

/// The caller supplies readable input bytes and releases the owned result with
/// `cinegram_catalog_free`. A null pointer signals invalid input.
#[no_mangle]
pub unsafe extern "C" fn cinegram_catalog_run(
    operation: i32,
    data: *const u8,
    length: usize,
) -> CatalogBuffer {
    let Some(input) = parse(data, length) else {
        return INVALID;
    };
    let output = match operation {
        0 => request_path(&input),
        1 => catalogue(&input),
        _ => return INVALID,
    };
    serialize(output)
}

#[no_mangle]
pub unsafe extern "C" fn cinegram_catalog_movie(
    id: *const c_char,
    film: *const u8,
    film_length: usize,
    staff: *const u8,
    staff_length: usize,
) -> CatalogBuffer {
    if id.is_null() {
        return INVALID;
    }
    let Ok(id) = CStr::from_ptr(id).to_str() else {
        return INVALID;
    };
    let Some(film) = parse(film, film_length).filter(Value::is_object) else {
        return INVALID;
    };
    let staff = parse(staff, staff_length).unwrap_or(Value::Null);
    serialize(movie(id, &film, &staff))
}

#[no_mangle]
pub unsafe extern "C" fn cinegram_catalog_free(buffer: CatalogBuffer) {
    if !buffer.data.is_null() {
        drop(Box::from_raw(ptr::slice_from_raw_parts_mut(
            buffer.data.cast_mut(),
            buffer.length,
        )));
    }
}
