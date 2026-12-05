use codeverse_core::Repository;

fn main() {
    let mut args = std::env::args_os().skip(1);
    let Some(root) = args.next() else {
        eprintln!("Usage: codeverse-analyze <local-directory>");
        std::process::exit(2);
    };
    if args.next().is_some() {
        eprintln!("Expected one local directory");
        std::process::exit(2);
    }
    match Repository::scan(root)
        .and_then(|repo| serde_json::to_string_pretty(&repo.graph).map_err(|e| e.to_string()))
    {
        Ok(json) => println!("{json}"),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    }
}
