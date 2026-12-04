//! Command-line argument parsing for the `vaern` binary.
//!
//! The surface is four commands and three options, so it is parsed by hand.
//! The general-purpose parser this replaces touched about 0.2 MB of code
//! pages on every start, a measurable share of a `hello.ts` run's peak
//! working set, to parse two or three words.
//!
//! Usage, help and error text keep the layout users already see; exit codes
//! are unchanged (0 for help and version, 2 for a usage error).

use std::ffi::OsString;
use std::path::PathBuf;

/// What the command line asks for.
#[derive(Debug, PartialEq)]
pub enum Command {
    /// `vaern run` (`serve: false`) or `vaern mcp serve` (`serve: true`).
    Run {
        serve: bool,
        run: RunArgs,
    },
    Replay {
        id: String,
    },
    Verify {
        id: String,
    },
}

/// The options and operands shared by `run` and `mcp serve`.
#[derive(Debug, Default, PartialEq)]
pub struct RunArgs {
    pub no_journal: bool,
    pub budget_usd: Option<u64>,
    pub budget_tokens: Option<u64>,
    /// `--policy`: the `vaern.toml` to enforce instead of the one found by
    /// walking up from the script.
    pub policy: Option<PathBuf>,
    pub file: PathBuf,
    pub args: Vec<String>,
}

/// Text to print instead of running anything, and the exit code after it.
#[derive(Debug, PartialEq)]
pub struct Exit {
    pub text: String,
    /// Help and version go to stdout; usage errors to stderr.
    pub stderr: bool,
    pub code: u8,
}

const VERSION: &str = concat!("vaern ", env!("VAERN_VERSION"), "\n");

const COMMANDS: &str = "Commands:
  run      Run a JavaScript or TypeScript file
  replay   Run a recorded script again with every effect served from its journal; exit 0 when it prints the same transcript and ends the same way, 1 at the first difference
  journal  Inspect run journals
  mcp      Model Context Protocol servers
  help     Print this message or the help of the given subcommand(s)
";

const ID_HELP: &str = "Arguments:
  <ID>  Run id from .vaern/runs, or `latest`

Options:
  -h, --help  Print help
";

/// Help for each command path; `-h` and `--help` print the same text below
/// the top level.
fn help(path: &[&str], long: bool) -> Option<String> {
    let text = match path {
        [] if long => format!(
            "Vaern is an agent-native JavaScript and TypeScript runtime. Each run's effects are recorded in a hash-chained journal under .vaern/runs.\n\nUsage: vaern <COMMAND>\n\n{COMMANDS}\nOptions:\n  -h, --help\n          Print help (see a summary with '-h')\n\n  -V, --version\n          Print version\n"
        ),
        [] => format!(
            "An agent-native JavaScript and TypeScript runtime.\n\nUsage: vaern <COMMAND>\n\n{COMMANDS}\nOptions:\n  -h, --help     Print help (see more with '--help')\n  -V, --version  Print version\n"
        ),
        ["run"] => "Run a JavaScript or TypeScript file

Usage: vaern run [OPTIONS] <FILE> [ARGS]...

Arguments:
  <FILE>     Target script file to execute
  [ARGS]...  Arguments passed to the script

Options:
      --no-journal              Do not write a journal for this run
      --budget-usd <USD>        Most the run may reserve for model calls and priced tools, in estimated USD; a script's budget() cannot raise it
      --budget-tokens <TOKENS>  Most the run may reserve in model tokens; a script's budget() cannot raise it
      --policy <FILE>           vaern.toml to enforce; without it, the first vaern.toml in the script's directory or above it
  -h, --help                    Print help
"
        .to_string(),
        ["replay"] => format!(
            "Run a recorded script again with every effect served from its journal; exit 0 when it prints the same transcript and ends the same way, 1 at the first difference\n\nUsage: vaern replay <ID>\n\n{ID_HELP}"
        ),
        ["journal"] => "Inspect run journals

Usage: vaern journal <COMMAND>

Commands:
  verify  Check a run's hash chain: exit 0 when intact and sealed, 2 when intact but unsealed, 1 when it does not verify
  help    Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
"
        .to_string(),
        ["journal", "verify"] => format!(
            "Check a run's hash chain: exit 0 when intact and sealed, 2 when intact but unsealed, 1 when it does not verify\n\nUsage: vaern journal verify <ID>\n\n{ID_HELP}"
        ),
        ["mcp"] => "Model Context Protocol servers

Usage: vaern mcp <COMMAND>

Commands:
  serve  Serve the tools a script declares with server() to one MCP client over stdin and stdout; console output goes to stderr
  help   Print this message or the help of the given subcommand(s)

Options:
  -h, --help  Print help
"
        .to_string(),
        ["mcp", "serve"] => "Serve the tools a script declares with server() to one MCP client over stdin and stdout; console output goes to stderr

Usage: vaern mcp serve [OPTIONS] <FILE> [ARGS]...

Arguments:
  <FILE>     Script that calls server() from vaern:mcp
  [ARGS]...  Arguments passed to the script

Options:
      --no-journal              Do not write a journal for this run
      --budget-usd <USD>        Most the server may reserve for model calls and priced tools, in estimated USD
      --budget-tokens <TOKENS>  Most the server may reserve in model tokens
      --policy <FILE>           vaern.toml to enforce; without it, the first vaern.toml in the script's directory or above it
  -h, --help                    Print help
"
        .to_string(),
        _ => return None,
    };
    Some(text)
}

fn print(text: String) -> Exit {
    Exit {
        text,
        stderr: false,
        code: 0,
    }
}

/// A usage error: the message, an optional tip, and the usage line.
fn usage_error(message: &str, tip: Option<&str>, usage: Option<&str>) -> Exit {
    let mut text = format!("error: {message}\n\n");
    if let Some(tip) = tip {
        text.push_str(&format!("  tip: {tip}\n\n"));
    }
    if let Some(usage) = usage {
        text.push_str(&format!("Usage: {usage}\n\n"));
    }
    text.push_str("For more information, try '--help'.\n");
    Exit {
        text,
        stderr: true,
        code: 2,
    }
}

/// A group named without a subcommand prints its help to stderr, exit 2.
fn missing_subcommand(path: &[&str]) -> Exit {
    Exit {
        text: help(path, false).unwrap_or_default(),
        stderr: true,
        code: 2,
    }
}

/// Parses the arguments after the program name.
pub fn parse(raw: impl IntoIterator<Item = OsString>) -> Result<Command, Exit> {
    let mut tokens = raw.into_iter();
    let Some(first) = tokens.next() else {
        return Err(missing_subcommand(&[]));
    };
    let rest: Vec<OsString> = tokens.collect();
    match first.to_str() {
        Some("run") => parse_run(false, rest).map(|run| Command::Run { serve: false, run }),
        Some("replay") => parse_id(&["replay"], rest).map(|id| Command::Replay { id }),
        Some("journal") => match first_word(&rest).as_deref() {
            Some("verify") => parse_id(&["journal", "verify"], rest[1..].to_vec())
                .map(|id| Command::Verify { id }),
            word => group(&["journal"], word, &rest),
        },
        Some("mcp") => match first_word(&rest).as_deref() {
            Some("serve") => {
                parse_run(true, rest[1..].to_vec()).map(|run| Command::Run { serve: true, run })
            }
            word => group(&["mcp"], word, &rest),
        },
        Some("help") => help_command(&[], &rest),
        Some("-h") => Err(print(help(&[], false).unwrap_or_default())),
        Some("--help") => Err(print(help(&[], true).unwrap_or_default())),
        Some("-V" | "--version") => Err(print(VERSION.to_string())),
        _ => {
            let shown = first.to_string_lossy();
            if shown.starts_with('-') {
                let message = format!("unexpected argument '{shown}' found");
                Err(usage_error(&message, None, Some("vaern <COMMAND>")))
            } else {
                let message = format!("unrecognized subcommand '{shown}'");
                Err(usage_error(&message, None, Some("vaern <COMMAND>")))
            }
        }
    }
}

fn first_word(rest: &[OsString]) -> Option<String> {
    rest.first().map(|word| word.to_string_lossy().into_owned())
}

/// `journal` or `mcp` followed by something other than its one subcommand.
fn group(path: &[&str], word: Option<&str>, rest: &[OsString]) -> Result<Command, Exit> {
    match word {
        None => Err(missing_subcommand(path)),
        Some("-h" | "--help") => Err(print(help(path, false).unwrap_or_default())),
        Some("help") => help_command(path, &rest[1..]),
        Some(other) => {
            let message = if other.starts_with('-') {
                format!("unexpected argument '{other}' found")
            } else {
                format!("unrecognized subcommand '{other}'")
            };
            let usage = format!("vaern {} <COMMAND>", path.join(" "));
            Err(usage_error(&message, None, Some(&usage)))
        }
    }
}

/// `help [COMMAND]...`, below the top level or a group.
fn help_command(prefix: &[&str], rest: &[OsString]) -> Result<Command, Exit> {
    let words: Vec<String> = rest
        .iter()
        .map(|w| w.to_string_lossy().into_owned())
        .collect();
    let mut path: Vec<&str> = prefix.to_vec();
    path.extend(words.iter().map(String::as_str));
    match help(&path, true) {
        Some(text) => Err(print(text)),
        None => {
            let unknown = words.last().map(String::as_str).unwrap_or_default();
            let message = format!("unrecognized subcommand '{unknown}'");
            Err(usage_error(&message, None, Some("vaern <COMMAND>")))
        }
    }
}

/// `replay <ID>` and `journal verify <ID>`.
fn parse_id(path: &[&str], rest: Vec<OsString>) -> Result<String, Exit> {
    let usage = format!("vaern {} <ID>", path.join(" "));
    let mut id = None;
    let mut operands_only = false;
    for token in rest {
        let word = token.to_string_lossy().into_owned();
        if !operands_only {
            match word.as_str() {
                "-h" | "--help" => return Err(print(help(path, false).unwrap_or_default())),
                "--" => {
                    operands_only = true;
                    continue;
                }
                _ if word.starts_with('-') && word.len() > 1 => {
                    let message = format!("unexpected argument '{word}' found");
                    let tip = format!("to pass '{word}' as a value, use '-- {word}'");
                    return Err(usage_error(&message, Some(&tip), Some(&usage)));
                }
                _ => {}
            }
        }
        if id.is_some() {
            let message = format!("unexpected argument '{word}' found");
            return Err(usage_error(&message, None, Some(&usage)));
        }
        id = Some(word);
    }
    id.ok_or_else(|| {
        let message = "the following required arguments were not provided:\n  <ID>";
        usage_error(message, None, Some(&usage))
    })
}

/// A USD amount as nano-USD, the unit budgets count in.
fn parse_usd(text: &str) -> Result<u64, String> {
    match text.parse::<f64>() {
        Ok(usd) if usd.is_finite() && (0.0..=1.0e9).contains(&usd) => {
            Ok((usd * 1.0e9).round() as u64)
        }
        _ => Err(format!(
            "'{text}' is not an amount in USD; give a number such as 0.25"
        )),
    }
}

fn parse_tokens(text: &str) -> Result<u64, String> {
    text.parse::<u64>()
        .map_err(|_| format!("'{text}' is not a whole number of tokens"))
}

/// `run` and `mcp serve`. Options are read until the script's first
/// argument; from there on every word, `-`-prefixed or not, is the script's.
fn parse_run(serve: bool, rest: Vec<OsString>) -> Result<RunArgs, Exit> {
    let path: &[&str] = if serve { &["mcp", "serve"] } else { &["run"] };
    let command = path.join(" ");
    let full_usage = format!("vaern {command} [OPTIONS] <FILE> [ARGS]...");
    let mut out = RunArgs::default();
    let mut file: Option<PathBuf> = None;
    let mut tokens = rest.into_iter().peekable();
    let mut seen = [false; 4];
    while let Some(token) = tokens.next() {
        let word = token.to_string_lossy().into_owned();
        if word == "--" {
            if file.is_none() {
                file = tokens.next().map(PathBuf::from);
            }
            for arg in tokens.by_ref() {
                out.args.push(script_arg(arg, &full_usage)?);
            }
            break;
        }
        let (name, inline) = match word.split_once('=') {
            Some((name, value)) if name.starts_with("--") => (name, Some(value.to_string())),
            _ => (word.as_str(), None),
        };
        let option = match name {
            "-h" | "--help" | "--no-journal" => Some((name, None)),
            "--budget-usd" => Some((name, Some("<USD>"))),
            "--budget-tokens" => Some((name, Some("<TOKENS>"))),
            "--policy" => Some((name, Some("<FILE>"))),
            _ => None,
        };
        match option {
            Some((flag, None)) => {
                if let Some(value) = inline {
                    let message = format!(
                        "unexpected value '{value}' for '{flag}' found; no more were expected"
                    );
                    let usage = format!("vaern {command} {flag} <FILE> [ARGS]...");
                    return Err(usage_error(&message, None, Some(&usage)));
                }
                if flag != "--no-journal" {
                    return Err(print(help(path, false).unwrap_or_default()));
                }
                once(&mut seen[0], "--no-journal", &full_usage)?;
                out.no_journal = true;
            }
            Some((flag, Some(value_name))) => {
                let shown = format!("{flag} {value_name}");
                let value = match inline {
                    Some(value) => value,
                    None => match tokens.next() {
                        Some(value) => value.to_string_lossy().into_owned(),
                        None => {
                            let message =
                                format!("a value is required for '{shown}' but none was supplied");
                            return Err(usage_error(&message, None, None));
                        }
                    },
                };
                let parsed = if flag == "--budget-usd" {
                    once(&mut seen[1], &shown, &full_usage)?;
                    parse_usd(&value).map(|nano| out.budget_usd = Some(nano))
                } else if flag == "--policy" {
                    once(&mut seen[3], &shown, &full_usage)?;
                    if value.is_empty() {
                        Err("the path is empty".to_string())
                    } else {
                        out.policy = Some(PathBuf::from(&value));
                        Ok(())
                    }
                } else {
                    once(&mut seen[2], &shown, &full_usage)?;
                    parse_tokens(&value).map(|tokens| out.budget_tokens = Some(tokens))
                };
                if let Err(reason) = parsed {
                    let message = format!("invalid value '{value}' for '{shown}': {reason}");
                    return Err(usage_error(&message, None, None));
                }
            }
            None if file.is_none() => {
                if word.starts_with('-') && word.len() > 1 {
                    let message = format!("unexpected argument '{word}' found");
                    let tip = format!("to pass '{word}' as a value, use '-- {word}'");
                    return Err(usage_error(&message, Some(&tip), Some(&full_usage)));
                }
                file = Some(PathBuf::from(token));
            }
            None => {
                out.args.push(script_arg(token, &full_usage)?);
                for arg in tokens.by_ref() {
                    out.args.push(script_arg(arg, &full_usage)?);
                }
            }
        }
    }
    match file {
        Some(file) => {
            out.file = file;
            Ok(out)
        }
        None => {
            let message = "the following required arguments were not provided:\n  <FILE>";
            let usage = format!("vaern {command} <FILE> [ARGS]...");
            Err(usage_error(message, None, Some(&usage)))
        }
    }
}

fn once(seen: &mut bool, shown: &str, usage: &str) -> Result<(), Exit> {
    if *seen {
        let message = format!("the argument '{shown}' cannot be used multiple times");
        return Err(usage_error(&message, None, Some(usage)));
    }
    *seen = true;
    Ok(())
}

/// Script arguments reach `process.argv` as strings, so they must be UTF-8.
fn script_arg(token: OsString, usage: &str) -> Result<String, Exit> {
    token.into_string().map_err(|token| {
        let message = format!(
            "invalid UTF-8 was detected in script argument '{}'",
            token.to_string_lossy()
        );
        usage_error(&message, None, Some(usage))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(words: &[&str]) -> Result<Command, Exit> {
        parse(words.iter().map(OsString::from))
    }

    fn run_args(words: &[&str]) -> RunArgs {
        match run(words) {
            Ok(Command::Run { run, .. }) => run,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn options_before_and_after_the_file_apply_until_the_first_script_argument() {
        let a = run_args(&[
            "run",
            "--budget-usd=0.5",
            "app.ts",
            "--no-journal",
            "x",
            "--budget-tokens",
            "9",
        ]);
        assert!(a.no_journal);
        assert_eq!(a.budget_usd, Some(500_000_000));
        assert_eq!(a.budget_tokens, None);
        assert_eq!(a.file, PathBuf::from("app.ts"));
        assert_eq!(a.args, ["x", "--budget-tokens", "9"]);
    }

    #[test]
    fn double_dash_ends_options() {
        assert_eq!(
            run_args(&["run", "app.ts", "--", "--no-journal"]).args,
            ["--no-journal"]
        );
        let a = run_args(&["run", "--", "app.ts", "b"]);
        assert_eq!(
            (a.file, a.args),
            (PathBuf::from("app.ts"), vec!["b".to_string()])
        );
        assert_eq!(
            run_args(&["run", "app.ts", "x", "--", "y"]).args,
            ["x", "--", "y"]
        );
    }

    #[test]
    fn policy_takes_a_path_once() {
        // Options are read until the script's first argument, so a later
        // --policy belongs to the script.
        let a = run_args(&[
            "run",
            "--policy",
            "conf/vaern.toml",
            "app.ts",
            "x",
            "--policy",
        ]);
        assert_eq!(a.policy, Some(PathBuf::from("conf/vaern.toml")));
        assert_eq!(a.args, ["x", "--policy"]);
        assert_eq!(
            run_args(&["run", "--policy=p.toml", "a.ts"]).policy,
            Some(PathBuf::from("p.toml"))
        );
        assert_eq!(run_args(&["run", "a.ts"]).policy, None);
        for words in [
            &["run", "--policy", "a.toml", "--policy", "b.toml", "a.ts"][..],
            &["run", "--policy=", "a.ts"],
            &["run", "--policy"],
        ] {
            assert_eq!(run(words).unwrap_err().code, 2, "{words:?}");
        }
    }

    #[test]
    fn unknown_dash_word_is_a_script_argument_only_after_the_file() {
        assert_eq!(run_args(&["run", "app.ts", "-x"]).args, ["-x"]);
        let err = run(&["run", "-x", "app.ts"]).unwrap_err();
        assert_eq!(err.code, 2);
        assert!(err.text.starts_with(
            "error: unexpected argument '-x' found\n\n  tip: to pass '-x' as a value, use '-- -x'"
        ));
    }

    #[test]
    fn usage_errors_exit_two_on_stderr() {
        for words in [
            &["run"][..],
            &["run", "--no-journal", "--no-journal", "a.ts"],
            &["run", "--budget-usd", "abc", "a.ts"],
            &["run", "--budget-tokens"],
            &["run", "--no-journal=1", "a.ts"],
            &["replay"],
            &["replay", "a", "b"],
            &["bogus"],
            &["--nope"],
            &["help", "nope"],
            &["mcp", "serve"],
            &[],
            &["journal"],
        ] {
            let err = run(words).unwrap_err();
            assert_eq!((err.code, err.stderr), (2, true), "{words:?}: {}", err.text);
        }
        let err = run(&["run", "--budget-usd", "abc", "a.ts"]).unwrap_err();
        assert_eq!(
            err.text,
            "error: invalid value 'abc' for '--budget-usd <USD>': 'abc' is not an amount in USD; give a number such as 0.25\n\nFor more information, try '--help'.\n"
        );
    }

    #[test]
    fn help_and_version_exit_zero_on_stdout() {
        for words in [
            &["--help"][..],
            &["-h"],
            &["-V"],
            &["help"],
            &["help", "run"],
            &["help", "journal", "verify"],
            &["journal", "help", "verify"],
            &["run", "--help"],
            &["run", "app.ts", "-h"],
            &["mcp", "serve", "-h"],
            &["replay", "--help"],
        ] {
            let exit = run(words).unwrap_err();
            assert_eq!((exit.code, exit.stderr), (0, false), "{words:?}");
        }
        assert_eq!(run(&["--version"]).unwrap_err().text, VERSION);
    }

    #[test]
    fn commands_parse_to_their_operands() {
        assert_eq!(
            run(&["replay", "latest"]).unwrap(),
            Command::Replay {
                id: "latest".into()
            }
        );
        assert_eq!(
            run(&["journal", "verify", "r1"]).unwrap(),
            Command::Verify { id: "r1".into() }
        );
        assert!(matches!(
            run(&["mcp", "serve", "s.ts"]).unwrap(),
            Command::Run { serve: true, .. }
        ));
    }
}
