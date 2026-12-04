//! Defines the structured error types for the Vaern core runtime.
//!
//! This module provides actionable, context-rich error reporting for
//! TypeScript parsing, module resolution, runtime evaluation, and environment operations.
//! Every user-facing variant reports what failed, the source location (file:line:col),
//! and a recommended remediation action.

use thiserror::Error;

/// Core error enum representing all failure modes in the Vaern runtime.
#[derive(Debug, Error)]
pub enum VaernError {
    /// Failure accessing or reading a file on disk.
    #[error(
        "failed to read source file '{path}': {source}. Check file permissions and verify the path exists."
    )]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },

    /// Syntax error encountered while parsing JavaScript or TypeScript source.
    #[error(
        "syntax error in '{file}:{line}:{col}': {message}. Correct the syntax at the indicated location."
    )]
    Syntax {
        file: String,
        line: usize,
        col: usize,
        message: String,
    },

    /// TypeScript language construct that is intentionally rejected in M1a.
    #[error(
        "unsupported TypeScript feature '{feature}' in '{file}:{line}:{col}': {message}. Feature is not supported in M1a; rewrite using standard ES2022 syntax."
    )]
    UnsupportedFeature {
        file: String,
        line: usize,
        col: usize,
        feature: String,
        message: String,
    },

    /// Failure resolving an ES-module import. `tried` lists the paths and
    /// package.json fields consulted, in order.
    #[error(
        "module resolution failed for '{specifier}' imported by '{referrer}': {reason}.{}\n{action}",
        tried_list(.tried)
    )]
    ModuleResolution {
        specifier: String,
        referrer: String,
        reason: String,
        tried: Vec<String>,
        action: String,
    },

    /// Uncaught JavaScript runtime exception during execution.
    #[error(
        "runtime exception in '{file}': {message}\nInspect the call stack and handle the error."
    )]
    Execution { file: String, message: String },

    /// Engine initialization or configuration failure.
    #[error("engine initialization failed: {reason}. Check host system resource limits.")]
    EngineInit { reason: String },

    /// HTTP client fetch failure during execution.
    #[error("fetch failed at stage '{stage}' for '{url}': {message}. {action}")]
    Fetch {
        stage: String,
        url: String,
        message: String,
        action: String,
    },

    /// HTTP server failure during binding or execution.
    #[error("server failed on '{hostname}:{port}': {message}. {action}")]
    Server {
        hostname: String,
        port: u16,
        message: String,
        action: String,
    },

    /// `vaern:fs` failure. `stage` is `resolve`, `open`, `read` or `write`;
    /// `code` is a POSIX-style name such as `ENOENT`.
    #[error("fs {stage} failed for '{path}' ({code}): {message}. {action}")]
    Fs {
        stage: String,
        code: String,
        path: String,
        message: String,
        action: String,
    },

    /// Module source over the size the loader reads into the heap.
    #[error(
        "source file '{path}' is larger than the {limit_mib} MiB module size limit. Split the module, or read large data at run time with vaern:fs."
    )]
    SourceTooLarge { path: String, limit_mib: u64 },

    /// A `vaern:ai` model call failed. `stage` is `config`, `connect`, `http`,
    /// `parse` or `schema`; `status` is the HTTP status, 0 when there was none.
    /// `sent` is false only when the failure is known to have come before
    /// any of the request was written, so the provider cannot have billed it.
    #[error("model call failed at stage '{stage}' for '{url}': {message}. {action}")]
    Model {
        stage: String,
        url: String,
        status: u16,
        message: String,
        action: String,
        sent: bool,
    },

    /// An MCP server could not be started, agreed with, or called. `stage`
    /// is `config`, `spawn`, `negotiate`, `call`, `exited`, `timeout` or
    /// `protocol`; `code` names the case, such as `UNSUPPORTED_VERSION`.
    #[error("MCP server '{server}' failed at stage '{stage}' ({code}): {message}. {action}")]
    Mcp {
        stage: String,
        code: String,
        server: String,
        message: String,
        action: String,
    },

    /// A budget refused a reservation or could not be opened. `code` is
    /// `RESERVE_EXCEEDS_REMAINING` (with `unit`, `reserve` and `remaining`
    /// in nano-USD or tokens), `LEDGER_BUSY`, `INVALID` or `LEDGER`.
    #[error("budget {code}: {message}. {action}")]
    Budget {
        code: String,
        unit: Option<String>,
        reserve: u64,
        remaining: u64,
        message: String,
        action: String,
    },

    /// The effect journal could not be created, written or read. `stage` is
    /// `create`, `write`, `read` or `locate`.
    #[error("journal {stage} failed for '{path}': {reason}. {action}")]
    Journal {
        stage: String,
        path: String,
        reason: String,
        action: String,
    },

    /// A journal whose hash chain or record sequence does not verify.
    #[error("journal '{path}' fails verification at record {seq}: {reason}. {action}")]
    JournalTampered {
        path: String,
        seq: u64,
        reason: String,
        action: String,
    },

    /// `vaern replay` cannot start or go on. `code` is `UNSEALED`,
    /// `MALFORMED`, `TRUNCATED`, `UNSUPPORTED` or `MCP_SERVED`.
    #[error("replay {code}: {message}. {action}")]
    Replay {
        code: String,
        message: String,
        action: String,
    },

    /// A source file the recorded run loaded is not the same file now.
    #[error(
        "replay refused: '{path}' has changed since the run was recorded (sha256 {recorded}, now {current}). Restore the recorded source, or record a new run."
    )]
    ReplaySourceChanged {
        path: String,
        recorded: String,
        current: String,
    },

    /// A replay printed, started or ended something other than the
    /// recording at record `seq`. Both sides are cut to 200 bytes.
    #[error(
        "replay of run '{run_id}' diverged at record {seq}: expected {expected}, got {actual}. The script, or something it reads live (the clock, the environment, timer order), behaved differently; the journal holds the recorded run."
    )]
    ReplayDivergence {
        run_id: String,
        seq: u64,
        expected: String,
        actual: String,
    },

    /// An error served from a journal during a replay, as it was recorded.
    #[error("{message}")]
    Replayed { message: String },

    /// A `vaern.toml` policy that does not parse or validate.
    #[error("invalid policy '{path}:{line}:{col}': {message}. {action}")]
    Policy {
        path: String,
        line: usize,
        col: usize,
        message: String,
        action: String,
    },

    /// An effect the `vaern.toml` policy does not grant. Boxed: it carries
    /// more text than any other variant, and every `Result` pays for the
    /// largest one.
    #[error("{0}")]
    PermissionDenied(Box<PermissionDenial>),

    /// A streamed HTTP response chunk could not be handed to the connection.
    #[error("response stream for server request {req_id} failed: {message}. {action}")]
    ServerStream {
        req_id: u64,
        message: String,
        action: String,
    },
}

/// What a policy refused, and why. `capability` is `fs.read`, `fs.write` or
/// `net`; `target` the physical path or `host:port`; `policy` the file.
#[derive(Debug, Error)]
#[error("{capability} denied for '{target}' by {policy}: {reason}. {action}")]
pub struct PermissionDenial {
    pub capability: &'static str,
    pub target: String,
    pub policy: String,
    pub reason: String,
    pub action: String,
}

fn tried_list(tried: &[String]) -> String {
    tried.iter().map(|t| format!("\n  tried: {t}")).collect()
}

/// Convenience result type alias for Vaern core operations.
pub type Result<T> = std::result::Result<T, VaernError>;
