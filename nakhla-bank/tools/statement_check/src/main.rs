use std::process::ExitCode;

fn main() -> ExitCode {
    let Some(path) = std::env::args().nth(1) else {
        eprintln!("usage: statement_check statement.csv");
        return ExitCode::from(2);
    };
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) => {
            eprintln!("{path}: {error}");
            return ExitCode::from(2);
        }
    };
    let problems = statement_check::check(&text);
    for problem in &problems {
        println!("{problem}");
    }
    if problems.is_empty() {
        println!("statement adds up");
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
