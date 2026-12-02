//! The Tokio runtime that carries a run's I/O, built on first use.
//!
//! A script that never fetches, reads a file, calls a model, serves HTTP or
//! connects to an MCP server needs no I/O threads. Building the multi-thread
//! runtime at engine start cost about 0.3 ms and 0.3 MB of peak working set
//! on every run; deferring it to the first effect removes both from those
//! runs, and a replay, which serves every effect from its journal, never
//! builds it.
//!
//! Only the JavaScript thread touches this type, so the cell needs no lock.
//! The SIGINT listener that drains HTTP servers is installed with the
//! runtime: a server cannot exist before the runtime that serves it.

use crate::error::{Result, VaernError};
use crate::server::HttpServer;
use std::cell::OnceCell;
use std::sync::Arc;
use tokio::runtime::{Builder, Handle, Runtime};

/// The HTTP servers SIGINT drains before the process exits.
pub(super) type ServerList = Arc<tokio::sync::Mutex<Vec<Arc<HttpServer>>>>;

/// Owns the I/O runtime once something has needed it.
pub(super) struct Io {
    runtime: OnceCell<Runtime>,
    servers: ServerList,
}

impl Io {
    pub(super) fn new(servers: ServerList) -> Self {
        Self {
            runtime: OnceCell::new(),
            servers,
        }
    }

    /// The runtime's handle, building the runtime on the first call.
    pub(super) fn handle(&self) -> Result<Handle> {
        if let Some(runtime) = self.runtime.get() {
            return Ok(runtime.handle().clone());
        }
        let runtime = Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .map_err(|err| VaernError::EngineInit {
                reason: format!(
                    "failed to start the I/O runtime: {err}; the system may be out of threads or handles"
                ),
            })?;
        let handle = runtime.handle().clone();
        let servers = Arc::clone(&self.servers);
        handle.spawn(async move {
            if tokio::signal::ctrl_c().await.is_ok() {
                let servers = servers.lock().await.clone();
                for server in servers {
                    server.close().await;
                }
                std::process::exit(0);
            }
        });
        // The cell was empty above and nothing else runs on this thread in
        // between, so the set cannot fail; a lost runtime would only shut
        // down unused.
        let _ = self.runtime.set(runtime);
        Ok(handle)
    }

    /// Whether the runtime has been built. Tests use it to prove a script
    /// without effects never starts I/O threads.
    #[cfg(test)]
    pub(super) fn started(&self) -> bool {
        self.runtime.get().is_some()
    }
}
