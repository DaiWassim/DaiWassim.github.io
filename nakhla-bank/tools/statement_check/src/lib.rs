//! Checks that a Nakhla Bank CSV statement adds up: every RIB key is right and every
//! balance equals the one before it plus the amount. Money is handled as integer centimes.

use std::collections::HashMap;

/// Splits semicolon separated text into rows, honouring quoted fields.
pub fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut field) = (Vec::new(), Vec::new(), String::new());
    let mut quoted = false;
    let mut chars = text.trim_start_matches('\u{feff}').chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            ';' if !quoted => row.push(std::mem::take(&mut field)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            '\r' if !quoted => {}
            _ => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

pub fn centimes(text: &str) -> Option<i64> {
    let (sign, digits) = match text.strip_prefix('-') {
        Some(rest) => (-1, rest),
        None => (1, text),
    };
    let (whole, cents) = digits.split_once('.')?;
    let all_digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if !all_digits(whole) || !all_digits(cents) || cents.len() != 2 {
        return None;
    }
    let value = whole.parse::<i64>().ok()?.checked_mul(100)?;
    Some(sign * value.checked_add(cents.parse().ok()?)?)
}

pub fn valid_rib(rib: &str) -> bool {
    if rib.len() != 20 || !rib.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    let rest = rib[..18]
        .bytes()
        .chain(*b"00")
        .fold(0u32, |r, b| (r * 10 + u32::from(b - b'0')) % 97);
    rib[18..].parse() == Ok(97 - rest)
}

/// Returns one message per problem. The statement lists the newest operation first.
pub fn check(text: &str) -> Vec<String> {
    let mut problems = Vec::new();
    // For each account: what the next (older) row's balance has to be.
    let mut expected: HashMap<String, i64> = HashMap::new();
    for (index, row) in parse_csv(text).iter().enumerate().skip(1) {
        let line = index + 1;
        let parsed = match row.as_slice() {
            [_, _, amount, balance, rib] => centimes(amount).zip(centimes(balance)).map(|p| (p, rib)),
            _ => None,
        };
        let Some(((amount, balance), rib)) = parsed else {
            problems.push(format!("line {line}: cannot be read"));
            continue;
        };
        if !valid_rib(rib) {
            problems.push(format!("line {line}: wrong RIB key"));
        }
        if balance < 0 {
            problems.push(format!("line {line}: negative balance"));
        }
        if expected.get(rib).is_some_and(|&want| want != balance) {
            problems.push(format!("line {line}: balance does not follow from the newer row"));
        }
        expected.insert(rib.clone(), balance.saturating_sub(amount));
    }
    problems
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = include_str!("../../sample-statement.csv");

    #[test]
    fn sample_statement_adds_up() {
        assert_eq!(check(SAMPLE), Vec::<String>::new());
    }

    #[test]
    fn an_edited_amount_is_caught() {
        let edited = SAMPLE.replace("-3180.00", "-3100.00");
        assert_eq!(check(&edited).len(), 1);
    }

    #[test]
    fn money_and_rib_parsing() {
        assert_eq!(centimes("-4960.05"), Some(-496_005));
        assert_eq!(centimes("1.5"), None);
        assert_eq!(centimes("--1.00"), None);
        assert!(valid_rib("99900123000456700176"));
        assert!(!valid_rib("99900123000456700177"));
    }
}
