//! The `vaern.toml` capability policy: which files a run may read and write,
//! which hosts it may reach, which environment variables it may see, and
//! which programs it may start as MCP servers.
//!
//! The policy is parsed strictly. A table, key or value this module does not
//! know is an error with its `line:col`, because a misspelt `[fss]` that was
//! skipped would grant everything it was meant to restrict. Each capability
//! key is optional: an absent key leaves that capability unrestricted, and a
//! present key, even `[]`, is an allowlist. `deny` entries win over allows.
//!
//! Path entries are kept as written (made absolute against the policy's
//! directory) and resolved to their physical form at every check, as the
//! runtime's reserved directories are: a directory created or replaced by a
//! link after the policy was read is judged by what it is now, and an entry
//! that cannot be resolved grants nothing.

use crate::error::{Result, VaernError};
use std::path::{Path, PathBuf};
use toml::Spanned;
use toml::de::{DeTable, DeValue};

/// The policy file `vaern run` looks for when no `--policy` is given.
pub const FILE_NAME: &str = "vaern.toml";

/// A gated capability, named as errors and the journal name it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Capability {
    FsRead,
    FsWrite,
    Net,
    McpCommand,
}

impl Capability {
    pub fn name(self) -> &'static str {
        match self {
            Capability::FsRead => "fs.read",
            Capability::FsWrite => "fs.write",
            Capability::Net => "net",
            Capability::McpCommand => "mcp.command",
        }
    }
}

/// Refuses starting `program` as an MCP server unless `allowed`, an
/// `[mcp] commands` list of the policy at `policy`, names it exactly (without
/// case on Windows). A replay checks the list its journal recorded with
/// this, without the policy file.
pub fn check_command(policy: &str, allowed: &[String], program: &str) -> Result<()> {
    if env_name_allowed(allowed, program) {
        return Ok(());
    }
    Err(VaernError::PermissionDenied(Box::new(
        crate::error::PermissionDenial {
            capability: Capability::McpCommand.name(),
            target: program.to_string(),
            policy: policy.to_string(),
            reason: "[mcp] commands does not include it".to_string(),
            action: format!("Add '{program}' to [mcp] commands, exactly as connect() names it."),
        },
    )))
}

/// One `[net]` entry: a host, or every subdomain of one, on any port or one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostRule {
    host: String,
    subdomains: bool,
    port: Option<u16>,
}

impl HostRule {
    fn matches(&self, host: &str, port: u16) -> bool {
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        let host_ok = if self.subdomains {
            host.strip_suffix(&self.host)
                .is_some_and(|rest| rest.ends_with('.') && rest.len() > 1)
        } else {
            host == self.host
        };
        host_ok && self.port.is_none_or(|want| want == port)
    }
}

/// A loaded `vaern.toml`.
#[derive(Debug, Clone)]
pub struct Policy {
    path: PathBuf,
    sha256: String,
    fs_read: Option<Vec<PathBuf>>,
    fs_write: Option<Vec<PathBuf>>,
    fs_deny: Vec<PathBuf>,
    net_allow: Option<Vec<HostRule>>,
    net_deny: Vec<HostRule>,
    env_allow: Option<Vec<String>>,
    mcp_commands: Option<Vec<String>>,
}

/// The first `vaern.toml` in `entry`'s directory or one of its ancestors.
pub fn discover(entry: &Path) -> Result<Option<PathBuf>> {
    let absolute = std::path::absolute(entry).map_err(|source| VaernError::Io {
        path: entry.display().to_string(),
        source,
    })?;
    Ok(absolute
        .ancestors()
        .skip(1)
        .map(|dir| dir.join(FILE_NAME))
        .find(|candidate| candidate.is_file()))
}

impl Policy {
    /// Reads and validates the policy at `path`.
    pub fn load(path: &Path) -> Result<Policy> {
        let path = std::path::absolute(path).map_err(|source| VaernError::Io {
            path: path.display().to_string(),
            source,
        })?;
        let text = std::fs::read_to_string(&path).map_err(|source| VaernError::Io {
            path: path.display().to_string(),
            source,
        })?;
        Policy::parse(&path, &text)
    }

    /// Validates `text` as the policy file at `path`, which must be absolute.
    pub fn parse(path: &Path, text: &str) -> Result<Policy> {
        let base = path.parent().unwrap_or(Path::new("/")).to_path_buf();
        let mut policy = Policy {
            path: path.to_path_buf(),
            sha256: crate::journal::sha256_hex(text.as_bytes()),
            fs_read: None,
            fs_write: None,
            fs_deny: Vec::new(),
            net_allow: None,
            net_deny: Vec::new(),
            env_allow: None,
            mcp_commands: None,
        };
        let invalid = |span: std::ops::Range<usize>, message: String, action: &str| {
            let (line, col) = line_col(text, span.start);
            VaernError::Policy {
                path: path.display().to_string(),
                line,
                col,
                message,
                action: action.to_string(),
            }
        };
        let root = DeTable::parse(text).map_err(|err| {
            invalid(
                err.span().unwrap_or(0..0),
                err.message().trim().to_string(),
                "Fix the TOML syntax at that position.",
            )
        })?;
        for (table, value) in root.get_ref() {
            let keys: &[&str] = match table.get_ref().as_ref() {
                "fs" => &["read", "write", "deny"],
                "net" => &["allow", "deny"],
                "env" => &["allow"],
                "mcp" => &["commands"],
                other => {
                    return Err(invalid(
                        table.span(),
                        format!("unknown table [{other}]"),
                        "The tables a policy may hold are [fs], [net], [env] and [mcp].",
                    ));
                }
            };
            let DeValue::Table(entries) = value.get_ref() else {
                return Err(invalid(
                    value.span(),
                    format!("'{}' must be a table", table.get_ref()),
                    "Write it as a [table] header followed by its keys.",
                ));
            };
            for (key, list) in entries {
                let name = key.get_ref().as_ref();
                if !keys.contains(&name) {
                    return Err(invalid(
                        key.span(),
                        format!("unknown key '{name}' in [{}]", table.get_ref()),
                        &format!(
                            "The keys [{}] takes are: {}.",
                            table.get_ref(),
                            keys.join(", ")
                        ),
                    ));
                }
                let items = strings(list, &invalid)?;
                match (table.get_ref().as_ref(), name) {
                    ("fs", key) => {
                        let paths = items
                            .into_iter()
                            // Dropping `.` keeps the path a denial names readable;
                            // `..` stays, and resolution settles it at each check.
                            .map(|(entry, _)| {
                                base.join(entry)
                                    .components()
                                    .filter(|c| !matches!(c, std::path::Component::CurDir))
                                    .collect::<PathBuf>()
                            })
                            .collect();
                        match key {
                            "read" => policy.fs_read = Some(paths),
                            "write" => policy.fs_write = Some(paths),
                            _ => policy.fs_deny = paths,
                        }
                    }
                    ("net", key) => {
                        let rules = items
                            .into_iter()
                            .map(|(entry, span)| {
                                host_rule(&entry).map_err(|message| {
                                    invalid(span, message, "Write a host such as 'api.example.com', '*.example.com' or '127.0.0.1:8080', without a scheme or path.")
                                })
                            })
                            .collect::<Result<Vec<_>>>()?;
                        if key == "allow" {
                            policy.net_allow = Some(rules);
                        } else {
                            policy.net_deny = rules;
                        }
                    }
                    ("mcp", _) => {
                        policy.mcp_commands =
                            Some(items.into_iter().map(|(entry, _)| entry).collect());
                    }
                    _ => {
                        for (entry, span) in &items {
                            if entry.contains('=') {
                                return Err(invalid(
                                    span.clone(),
                                    format!("'{entry}' is not an environment variable name"),
                                    "List variable names only, such as 'OPENAI_API_KEY'.",
                                ));
                            }
                        }
                        policy.env_allow =
                            Some(items.into_iter().map(|(entry, _)| entry).collect());
                    }
                }
            }
        }
        Ok(policy)
    }

    /// The policy file, absolute.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// SHA-256 of the policy file as it was read, recorded in the journal.
    pub fn sha256(&self) -> &str {
        &self.sha256
    }

    /// Refuses `resolved`, a physical path from [`crate::fs::resolve`], unless
    /// the policy grants `capability` (a file one) on it.
    pub fn check_path(&self, capability: Capability, resolved: &Path) -> Result<()> {
        let allow = match capability {
            Capability::FsRead => &self.fs_read,
            Capability::FsWrite => &self.fs_write,
            Capability::Net | Capability::McpCommand => &None,
        };
        let covered = |entry: &PathBuf| {
            crate::fs::resolve(&entry.to_string_lossy())
                .is_ok_and(|dir| crate::fs::is_under(resolved, &dir))
        };
        let target = resolved.display().to_string();
        if let Some(entry) = self.fs_deny.iter().find(|entry| covered(entry)) {
            return Err(self.denied(
                capability,
                target,
                format!("[fs] deny lists '{}'", entry.display()),
                "Remove the entry from [fs] deny, or use a path outside it.",
            ));
        }
        match allow {
            Some(entries) if !entries.iter().any(covered) => Err(self.denied(
                capability,
                target,
                format!("[fs] {} does not include it", short(capability)),
                &format!(
                    "Add the file or a directory above it to [fs] {}.",
                    short(capability)
                ),
            )),
            _ => Ok(()),
        }
    }

    /// Whether a path rule applies to `capability`: its `[fs]` allow key is
    /// present, or `[fs] deny` has an entry. Without one, the capability is
    /// unrestricted and there is nothing a second name could step around.
    pub fn confines(&self, capability: Capability) -> bool {
        let allow = match capability {
            Capability::FsRead => &self.fs_read,
            Capability::FsWrite => &self.fs_write,
            Capability::Net | Capability::McpCommand => return false,
        };
        allow.is_some() || !self.fs_deny.is_empty()
    }

    /// Refuses a file that has more than one hard link, when a path rule
    /// applies to `capability`. Every name of a hard-linked file is the same
    /// file, and a rule sees only the name the script passed: a link inside
    /// an allowed directory would reach a file outside it, or one in a denied
    /// directory. `links` is read from the open handle, not from the path,
    /// so the file cannot be swapped between this check and the I/O.
    pub fn check_links(&self, capability: Capability, resolved: &Path, links: u64) -> Result<()> {
        if links <= 1 || !self.confines(capability) {
            return Ok(());
        }
        Err(self.denied(
            capability,
            resolved.display().to_string(),
            format!(
                "the file has {links} hard links, and [fs] rules cannot tell where the others are"
            ),
            "Copy the file to a path the policy grants and use the copy, or remove its other links.",
        ))
    }

    /// Refuses a write to a policy file: the one in force, or any file named
    /// `vaern.toml`, since one written next to a script would replace the
    /// policy found above it. A run under a policy cannot widen the policy of
    /// a later run.
    pub fn check_policy_write(&self, resolved: &Path) -> Result<()> {
        let named = resolved.file_name().is_some_and(|name| {
            let name = name.to_string_lossy();
            if cfg!(any(windows, target_os = "macos")) {
                name.eq_ignore_ascii_case(FILE_NAME)
            } else {
                name == FILE_NAME
            }
        });
        let in_force = crate::fs::resolve(&self.path.to_string_lossy())
            .is_ok_and(|own| crate::fs::is_under(resolved, &own));
        if !named && !in_force {
            return Ok(());
        }
        Err(self.denied(
            Capability::FsWrite,
            resolved.display().to_string(),
            "a run under a policy cannot write a policy file".to_string(),
            "Edit the policy outside the run.",
        ))
    }

    /// Refuses a request to `url` unless `[net]` grants its host and port.
    /// A port the URL leaves out is its scheme's default.
    pub fn check_url(&self, url: &url::Url) -> Result<()> {
        let port = url.port_or_known_default().unwrap_or(0);
        match url.host() {
            // Formatted as the rules are, so `[::1]` and `[0::1]` both match,
            // and an IPv4-mapped address is checked as the IPv4 address it
            // reaches: `[::ffff:127.0.0.1]` cannot step around a rule for
            // `127.0.0.1`.
            Some(url::Host::Ipv6(addr)) => match addr.to_ipv4_mapped() {
                Some(v4) => self.check_host(&v4.to_string(), port),
                None => self.check_host(&addr.to_string(), port),
            },
            Some(host) => self.check_host(&host.to_string(), port),
            None => self.check_host("", port),
        }
    }

    /// Refuses a connection to `host:port` unless `[net]` grants it.
    pub fn check_host(&self, host: &str, port: u16) -> Result<()> {
        let target = if host.contains(':') {
            format!("[{host}]:{port}")
        } else {
            format!("{host}:{port}")
        };
        if self.net_deny.iter().any(|rule| rule.matches(host, port)) {
            return Err(self.denied(
                Capability::Net,
                target,
                "[net] deny lists it".to_string(),
                "Remove the host from [net] deny, or call a different host.",
            ));
        }
        match &self.net_allow {
            Some(rules) if !rules.iter().any(|rule| rule.matches(host, port)) => Err(self.denied(
                Capability::Net,
                target,
                "[net] allow does not include it".to_string(),
                &format!("Add '{host}' to [net] allow."),
            )),
            _ => Ok(()),
        }
    }

    /// Whether `process.env` may hold the variable `name`. Windows folds
    /// the case of variable names, so the comparison does too there.
    pub fn env_allows(&self, name: &str) -> bool {
        self.env_allow
            .as_deref()
            .is_none_or(|allowed| env_name_allowed(allowed, name))
    }

    /// `[env] allow`, when the policy has the key.
    pub fn env_allow(&self) -> Option<&[String]> {
        self.env_allow.as_deref()
    }

    /// `[mcp] commands`, when the policy has the key.
    pub fn mcp_commands(&self) -> Option<&[String]> {
        self.mcp_commands.as_deref()
    }

    fn denied(
        &self,
        capability: Capability,
        target: String,
        reason: String,
        action: &str,
    ) -> VaernError {
        VaernError::PermissionDenied(Box::new(crate::error::PermissionDenial {
            capability: capability.name(),
            target,
            policy: self.path.display().to_string(),
            reason,
            action: action.to_string(),
        }))
    }
}

fn short(capability: Capability) -> &'static str {
    match capability {
        Capability::FsWrite => "write",
        _ => "read",
    }
}

/// A key's value as non-empty strings, each with its span.
fn strings(
    value: &Spanned<DeValue<'_>>,
    invalid: &impl Fn(std::ops::Range<usize>, String, &str) -> VaernError,
) -> Result<Vec<(String, std::ops::Range<usize>)>> {
    let DeValue::Array(items) = value.get_ref() else {
        return Err(invalid(
            value.span(),
            "expected an array of strings".to_string(),
            "Write the value as [\"...\", \"...\"].",
        ));
    };
    items
        .iter()
        .map(|item| match item.get_ref() {
            DeValue::String(text) if !text.is_empty() => Ok((text.to_string(), item.span())),
            _ => Err(invalid(
                item.span(),
                "expected a non-empty string".to_string(),
                "Every entry in the array must be a quoted, non-empty string.",
            )),
        })
        .collect()
}

/// Parses `host`, `*.domain`, `host:port`, `[v6]:port` or a bare IPv6 address.
fn host_rule(entry: &str) -> std::result::Result<HostRule, String> {
    if entry.contains("://") || entry.contains('/') {
        return Err(format!("'{entry}' is a URL, not a host"));
    }
    let (host, port) = if let Some(rest) = entry.strip_prefix('[') {
        match rest.split_once(']') {
            Some((host, "")) => (host, None),
            Some((host, tail)) => match tail.strip_prefix(':') {
                Some(port) => (host, Some(port)),
                None => return Err(format!("'{entry}' has text after the closing ']'")),
            },
            None => return Err(format!("'{entry}' has no closing ']'")),
        }
    } else if entry.matches(':').count() == 1 {
        entry
            .split_once(':')
            .map_or((entry, None), |(host, port)| (host, Some(port)))
    } else {
        (entry, None)
    };
    let port = match port {
        Some(text) => match text.parse::<u16>() {
            Ok(port) if port > 0 => Some(port),
            _ => {
                return Err(format!(
                    "'{text}' in '{entry}' is not a port from 1 to 65535"
                ));
            }
        },
        None => None,
    };
    let (host, subdomains) = match host.strip_prefix("*.") {
        Some(rest) => (rest, true),
        None => (host, false),
    };
    let allowed = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | ':' | '_');
    if host.is_empty() || !host.chars().all(allowed) {
        return Err(format!(
            "'{entry}' is not a host name or IP address; '*' may only start it as '*.'"
        ));
    }
    // An IPv6 address has many spellings; keep the one check_url compares,
    // which for an IPv4-mapped address is the IPv4 address.
    let host = match host.parse::<std::net::Ipv6Addr>() {
        Ok(addr) => addr
            .to_ipv4_mapped()
            .map_or_else(|| addr.to_string(), |v4| v4.to_string()),
        Err(_) => host.trim_end_matches('.').to_ascii_lowercase(),
    };
    Ok(HostRule {
        host,
        subdomains,
        port,
    })
}

/// Whether `name` is in `allowed`, an `[env] allow` list. A replay checks
/// the list its journal recorded with this, without the policy file.
pub fn env_name_allowed(allowed: &[String], name: &str) -> bool {
    allowed.iter().any(|entry| {
        if cfg!(windows) {
            entry.eq_ignore_ascii_case(name)
        } else {
            entry == name
        }
    })
}

/// 1-based line and column (in characters) of byte `offset` in `text`.
fn line_col(text: &str, offset: usize) -> (usize, usize) {
    let before = text.get(..offset).unwrap_or(text);
    let line = before.matches('\n').count() + 1;
    let col = before
        .rsplit('\n')
        .next()
        .map_or(0, |tail| tail.chars().count())
        + 1;
    (line, col)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy(text: &str) -> Result<Policy> {
        let dir = std::env::temp_dir().join("vaern-policy-tests");
        Policy::parse(&dir.join(FILE_NAME), text)
    }

    fn error_at(text: &str) -> (usize, usize, String) {
        match policy(text) {
            Err(VaernError::Policy {
                line, col, message, ..
            }) => (line, col, message),
            other => panic!("expected a policy error, got {other:?}"),
        }
    }

    #[test]
    fn test_empty_policy_restricts_nothing() {
        let p = policy("# nothing granted or refused\n").unwrap();
        assert!(p.check_host("example.com", 443).is_ok());
        assert!(p.env_allows("PATH"));
        let hosts = crate::fs::resolve(&std::env::temp_dir().to_string_lossy()).unwrap();
        assert!(p.check_path(Capability::FsRead, &hosts).is_ok());
    }

    #[test]
    fn test_unknown_table_key_and_type_report_their_position() {
        assert_eq!(error_at("[fss]\nread = []\n").0, 1);
        let (line, col, message) = error_at("[fs]\nread = []\nreed = [\"x\"]\n");
        assert_eq!((line, col), (3, 1));
        assert!(message.contains("unknown key 'reed' in [fs]"), "{message}");
        let (line, col, _) = error_at("[net]\nallow = \"example.com\"\n");
        assert_eq!((line, col), (2, 9));
        let (line, _, message) = error_at("[env]\nallow = [\"A\", 3]\n");
        assert_eq!(line, 2);
        assert!(message.contains("non-empty string"), "{message}");
        assert!(error_at("fs = 1\n").2.contains("must be a table"));
        assert!(!error_at("[fs\n").2.is_empty());
    }

    #[test]
    fn test_net_entries_parse_and_match() {
        let p = policy(
            "[net]\nallow = [\"api.example.com\", \"*.cdn.test\", \"127.0.0.1:8080\", \"[::1]:9000\"]\ndeny = [\"bad.cdn.test\"]\n",
        )
        .unwrap();
        assert!(p.check_host("API.Example.com", 443).is_ok());
        assert!(p.check_host("a.b.cdn.test", 80).is_ok());
        assert!(
            p.check_host("cdn.test", 80).is_err(),
            "*.domain must not match the domain itself"
        );
        assert!(p.check_host("evilcdn.test", 80).is_err());
        assert!(p.check_host("127.0.0.1", 8080).is_ok());
        assert!(p.check_host("127.0.0.1", 8081).is_err());
        assert!(p.check_host("::1", 9000).is_ok());
        match p.check_host("bad.cdn.test", 443) {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.capability, "net");
                assert_eq!(denial.target, "bad.cdn.test:443");
                assert!(denial.reason.contains("deny"), "{}", denial.reason);
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        for bad in [
            "https://x.com",
            "x.com/path",
            "*",
            "*x.com",
            "x.com:0",
            "x.com:http",
            "a b",
        ] {
            let text = format!("[net]\nallow = [\"{bad}\"]\n");
            assert_eq!(error_at(&text).0, 2, "{bad} should be refused");
        }
    }

    #[test]
    fn test_urls_match_on_host_and_effective_port() {
        let p =
            policy("[net]\nallow = [\"api.test\", \"[0:0::1]:8080\", \"10.0.0.1:443\"]\n").unwrap();
        let check = |url: &str| p.check_url(&url::Url::parse(url).unwrap());
        assert!(check("https://API.test/v1").is_ok());
        assert!(check("http://[::1]:8080/").is_ok());
        assert!(check("http://[::1]:8081/").is_err());
        assert!(check("https://10.0.0.1/").is_ok(), "https defaults to 443");
        assert!(check("http://10.0.0.1/").is_err(), "http defaults to 80");
        match check("http://[::2]/") {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.target, "[::2]:80");
                assert_eq!(denial.action, "Add '::2' to [net] allow.");
            }
            other => panic!("expected a denial, got {other:?}"),
        }
    }

    #[test]
    fn test_mcp_commands_name_the_programs_connect_may_start() {
        let p = policy("[mcp]\ncommands = [\"npx\", \"/opt/srv/bin/server\"]\n").unwrap();
        let allowed = p.mcp_commands().unwrap();
        let path = p.path().display().to_string();
        assert!(check_command(&path, allowed, "npx").is_ok());
        assert!(check_command(&path, allowed, "/opt/srv/bin/server").is_ok());
        assert_eq!(cfg!(windows), check_command(&path, allowed, "NPX").is_ok());
        match check_command(&path, allowed, "sh") {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(
                    (denial.capability, denial.target.as_str()),
                    ("mcp.command", "sh")
                );
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        assert!(
            policy("[fs]\nread = []\n")
                .unwrap()
                .mcp_commands()
                .is_none()
        );
        assert!(
            error_at("[mcp]\nservers = []\n")
                .2
                .contains("unknown key 'servers'")
        );
    }

    #[test]
    fn test_empty_allowlist_denies_everything_it_covers() {
        let p = policy("[net]\nallow = []\n[env]\nallow = []\n").unwrap();
        assert!(p.check_host("localhost", 80).is_err());
        assert!(!p.env_allows("PATH"));
    }

    #[test]
    fn test_env_allow_and_name_check() {
        let p = policy("[env]\nallow = [\"OPENAI_API_KEY\"]\n").unwrap();
        assert!(p.env_allows("OPENAI_API_KEY"));
        assert!(!p.env_allows("HOME"));
        assert_eq!(cfg!(windows), p.env_allows("openai_api_key"));
        assert!(
            error_at("[env]\nallow = [\"A=1\"]\n")
                .2
                .contains("not an environment variable name")
        );
    }

    #[test]
    fn test_ipv4_mapped_addresses_are_checked_as_ipv4() {
        let p = policy("[net]\ndeny = [\"127.0.0.1\"]\n").unwrap();
        let check = |url: &str| p.check_url(&url::Url::parse(url).unwrap());
        match check("http://[::ffff:127.0.0.1]:9/") {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.target, "127.0.0.1:9");
                assert_eq!(denial.reason, "[net] deny lists it");
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        assert!(check("http://[::ffff:7f00:1]/").is_err(), "hex spelling");
        assert!(check("http://[::ffff:127.0.0.2]/").is_ok());
        // Not mapped: a NAT64 address reaches a translator, another host.
        assert!(check("http://[64:ff9b::7f00:1]/").is_ok());

        // A rule written as a mapped address covers the IPv4 spelling too.
        let p = policy("[net]\nallow = [\"[::ffff:10.0.0.1]:443\"]\n").unwrap();
        assert!(
            p.check_url(&url::Url::parse("https://10.0.0.1/").unwrap())
                .is_ok()
        );
        assert!(
            p.check_url(&url::Url::parse("https://[::ffff:10.0.0.1]/").unwrap())
                .is_ok()
        );
    }

    #[test]
    fn test_hard_links_are_refused_only_under_a_path_rule() {
        let path = std::env::temp_dir().join("linked.txt");
        let reads = policy("[fs]\nread = [\"./data\"]\n").unwrap();
        assert!(reads.confines(Capability::FsRead));
        assert!(!reads.confines(Capability::FsWrite));
        assert!(reads.check_links(Capability::FsRead, &path, 1).is_ok());
        match reads.check_links(Capability::FsRead, &path, 2) {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.capability, "fs.read");
                assert!(denial.reason.contains("2 hard links"), "{}", denial.reason);
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        // No write rule: writes are unrestricted, links included.
        assert!(reads.check_links(Capability::FsWrite, &path, 2).is_ok());
        // A deny entry alone is a path rule for both.
        let deny = policy("[fs]\ndeny = [\"./private\"]\n").unwrap();
        assert!(deny.check_links(Capability::FsWrite, &path, 3).is_err());
        let none = policy("[net]\nallow = []\n").unwrap();
        assert!(none.check_links(Capability::FsRead, &path, 5).is_ok());
    }

    #[test]
    fn test_policy_files_are_not_writable_under_a_policy() {
        let root = std::env::temp_dir().join(format!("vaern-policy-own-{}", std::process::id()));
        std::fs::create_dir_all(root.join("sub")).unwrap();
        let root = crate::fs::resolve(&root.to_string_lossy()).unwrap();
        let own = root.join("custom.toml");
        std::fs::write(&own, "[net]\nallow = []\n").unwrap();
        let p = Policy::parse(&own, "[net]\nallow = []\n").unwrap();
        let file = |rel: &str| crate::fs::resolve(&root.join(rel).to_string_lossy()).unwrap();
        match p.check_policy_write(&file("custom.toml")) {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.capability, "fs.write");
                assert_eq!(
                    denial.reason,
                    "a run under a policy cannot write a policy file"
                );
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        // A new vaern.toml nearer a script would shadow the one in force.
        assert!(p.check_policy_write(&file("sub/vaern.toml")).is_err());
        if cfg!(any(windows, target_os = "macos")) {
            assert!(p.check_policy_write(&file("sub/VAERN.TOML")).is_err());
        }
        assert!(p.check_policy_write(&file("sub/vaern.toml.bak")).is_ok());
        assert!(p.check_policy_write(&file("notes.txt")).is_ok());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn test_paths_resolve_against_the_policy_and_deny_wins() {
        let root = std::env::temp_dir().join(format!("vaern-policy-paths-{}", std::process::id()));
        std::fs::create_dir_all(root.join("data").join("secrets")).unwrap();
        let root = crate::fs::resolve(&root.to_string_lossy()).unwrap();
        let p = Policy::parse(
            &root.join(FILE_NAME),
            "[fs]\nread = [\"./data\"]\nwrite = [\"./out\"]\ndeny = [\"data/secrets\"]\n",
        )
        .unwrap();
        let file = |rel: &str| crate::fs::resolve(&root.join(rel).to_string_lossy()).unwrap();
        assert!(
            p.check_path(Capability::FsRead, &file("data/notes.txt"))
                .is_ok()
        );
        assert!(
            p.check_path(Capability::FsRead, &file("data/../other.txt"))
                .is_err()
        );
        assert!(
            p.check_path(Capability::FsRead, &file("data/secrets/key"))
                .is_err()
        );
        assert!(
            p.check_path(Capability::FsWrite, &file("data/notes.txt"))
                .is_err()
        );
        // ./out does not exist yet; a write under it is still granted.
        assert!(
            p.check_path(Capability::FsWrite, &file("out/report.json"))
                .is_ok()
        );
        match p.check_path(Capability::FsRead, &file("elsewhere.txt")) {
            Err(VaernError::PermissionDenied(denial)) => {
                assert_eq!(denial.capability, "fs.read");
                assert!(
                    denial.reason.contains("[fs] read does not include it"),
                    "{}",
                    denial.reason
                );
                assert!(denial.action.contains("[fs] read"), "{}", denial.action);
            }
            other => panic!("expected a denial, got {other:?}"),
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn test_discover_walks_up_from_the_script() {
        let root = std::env::temp_dir().join(format!("vaern-policy-find-{}", std::process::id()));
        let nested = root.join("a").join("b");
        std::fs::create_dir_all(&nested).unwrap();
        let outside = discover(&nested.join("main.ts")).unwrap();
        assert!(outside.is_none_or(|found| !found.starts_with(&root)));
        std::fs::write(root.join(FILE_NAME), "").unwrap();
        assert_eq!(
            discover(&nested.join("main.ts")).unwrap(),
            Some(root.join(FILE_NAME))
        );
        std::fs::write(nested.join(FILE_NAME), "").unwrap();
        assert_eq!(
            discover(&nested.join("main.ts")).unwrap(),
            Some(nested.join(FILE_NAME))
        );
        std::fs::remove_dir_all(&root).ok();
    }
}
