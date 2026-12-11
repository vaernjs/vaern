//! Command-line interface for the Vaern runtime.
//!
//! Owns argument parsing, help output, version reporting, launching the
//! native runtime engine to execute TypeScript/JavaScript files, and the
//! commands that read and replay run journals.

mod args;

use args::{Command, RunArgs};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use vaern_core::{QuickJsRuntime, Runtime, RuntimeOptions, budget, journal, policy, replay};

/// `VAERN_HOME` when set, else `.vaern` in the working directory.
fn journal_home() -> PathBuf {
    match std::env::var_os("VAERN_HOME") {
        Some(home) if !home.is_empty() => PathBuf::from(home),
        _ => std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(".vaern"),
    }
}

/// The policy `--policy` names, else the first `vaern.toml` found walking up
/// from the script, else none. The error is the message to print.
fn load_policy(explicit: Option<PathBuf>, file: &Path) -> Result<Option<policy::Policy>, String> {
    let path = match explicit {
        Some(path) => Some(path),
        None => policy::discover(file).map_err(|err| err.to_string())?,
    };
    match path {
        Some(path) => policy::Policy::load(&path)
            .map(Some)
            .map_err(|err| err.to_string()),
        None => Ok(None),
    }
}

fn run(
    started: std::time::Instant,
    no_journal: bool,
    caps: budget::Limits,
    serve: bool,
    policy: Option<PathBuf>,
    file: PathBuf,
    args: Vec<String>,
) -> ExitCode {
    // Before anything else: a policy that does not load must stop the run
    // before it can reach a file or the network.
    let policy = match load_policy(policy, &file) {
        Ok(policy) => policy,
        Err(err) => {
            eprintln!("{err}");
            return ExitCode::FAILURE;
        }
    };
    let mut argv = vec!["vaern".to_string(), file.display().to_string()];
    argv.extend(args);

    // Creating the run directory costs about 1.5 ms of file-system calls on
    // Windows; started first, it finishes while the engine initialises.
    let pending = (!no_journal).then(|| journal::Journal::create_in_background(journal_home()));
    let options = RuntimeOptions { argv };
    let mut runtime = match QuickJsRuntime::new(options) {
        Ok(rt) => rt,
        Err(err) => {
            eprintln!("{err}");
            return ExitCode::FAILURE;
        }
    };
    if let Some(pending) = pending {
        runtime.set_journal_home(Some(journal_home()));
        runtime.set_pending_journal(pending);
    }
    if std::env::var_os("VAERN_STARTUP_TRACE").is_some_and(|value| !value.is_empty()) {
        runtime.trace_startup(started);
    }
    if let Err(err) = runtime.set_policy(policy) {
        eprintln!("{err}");
        return ExitCode::FAILURE;
    }
    // Named budget ledgers live under the same home, journal or not.
    runtime.set_budget(caps, Some(journal_home()));
    if serve {
        runtime.serve_mcp();
    }

    match runtime.run_file(&file) {
        Ok(0) if serve && !runtime.mcp_declared() => {
            eprintln!(
                "{}: the script ended without calling server() from vaern:mcp, so there was nothing to serve. Declare the tools with server({{ name, version, tools }}).",
                file.display()
            );
            ExitCode::FAILURE
        }
        // The run is over and recorded, so the process ends here without
        // dropping the runtime: freeing the engine's heap and joining the
        // I/O threads cost about 6 ms, more than a short script's whole run,
        // and the operating system reclaims both anyway. Files are closed
        // first so a ledger's lock is released at once, not when Windows
        // gets round to it. A failed run returns normally: one that stopped
        // before its journal opened still has an empty run directory to
        // remove on drop.
        Ok(code) => {
            runtime.release_files();
            let _ = std::io::stdout().flush();
            let _ = std::io::stderr().flush();
            std::process::exit(code)
        }
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}

fn verify(id: &str) -> ExitCode {
    let path = match journal::locate(&journal_home(), id) {
        Ok(path) => path,
        Err(err) => {
            eprintln!("{err}");
            return ExitCode::FAILURE;
        }
    };
    match journal::verify(&path) {
        Ok(v) => {
            let state = match (v.sealed, v.torn_tail) {
                (true, _) => "sealed",
                (false, true) => "unsealed, last line cut off (the run was interrupted)",
                (false, false) => "unsealed (the run was interrupted, or its end was removed)",
            };
            println!(
                "{}: {} records, {state}\nfinal hash {}",
                path.display(),
                v.records,
                v.final_hash
            );
            if v.sealed {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(2)
            }
        }
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}

/// Replays run `id` from the directory it was recorded in: the script and
/// module paths in its journal are read as they were given.
fn replay(id: &str) -> ExitCode {
    let plan = match journal::locate(&journal_home(), id) {
        Ok(path) => replay::Plan::load(&path),
        Err(err) => Err(err),
    };
    let outcome = match plan {
        Ok(plan) => match QuickJsRuntime::new(RuntimeOptions {
            argv: plan.argv.clone(),
        }) {
            Ok(mut runtime) => runtime.replay(plan),
            Err(err) => Err(err),
        },
        Err(err) => Err(err),
    };
    ExitCode::from(replay::report(&outcome) as u8)
}

fn main() -> ExitCode {
    // The engine-ready budget is measured from here; see trace_startup.
    let started = std::time::Instant::now();
    let command = match args::parse(std::env::args_os().skip(1)) {
        Ok(command) => command,
        Err(exit) => {
            // A closed pipe (`vaern --help | head`) is not worth a second error.
            let _ = if exit.stderr {
                std::io::stderr().write_all(exit.text.as_bytes())
            } else {
                std::io::stdout().write_all(exit.text.as_bytes())
            };
            return ExitCode::from(exit.code);
        }
    };
    match command {
        Command::Run { serve, run: args } => {
            let RunArgs {
                no_journal,
                budget_usd,
                budget_tokens,
                policy,
                file,
                args,
            } = args;
            let caps = budget::Limits {
                nano: budget_usd,
                tokens: budget_tokens,
            };
            run(started, no_journal, caps, serve, policy, file, args)
        }
        Command::Replay { id } => replay(&id),
        Command::Verify { id } => verify(&id),
    }
}
