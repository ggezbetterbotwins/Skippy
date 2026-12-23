# Tor runtime provenance

Skippy uses the unmodified Windows x86_64 Tor executable (0.4.9.18), GeoIP files and notices from the [Tor Project Expert Bundle 16.0.4](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz). This project is independent of the Tor Project.

The bundle was verified against its [detached signature](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz.asc) and [published signing fingerprint](https://support.torproject.org/tor-browser/getting-started/verifying-tor-browser/), EF6E286DDA85EA2A4BA7DE684E2C6E8793298290.

Bundle SHA-256 `a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9`

tor/tor.exe SHA-256 `67a4e82af0ff88e04d0cda06d185ce9f140001f182d485295f6e0442925abf43`

See docs/ for the included notices, the [Tor source release](https://dist.torproject.org/tor-0.4.9.18.tar.gz) and [Tor Browser build sources](https://gitlab.torproject.org/tpo/applications/tor-browser-build/-/tree/tbb-16.0.4-build1). To update, verify the new release signature and checksums, refresh the files and digest pin in desktop/tor.cjs, review changes to the control protocol, and repeat integration tests.

The Linux x86-64 build uses Tor and its three shared libraries from the [Linux Expert Bundle 16.0.4](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-linux-x86_64-16.0.4.tar.gz). Its [detached signature](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-linux-x86_64-16.0.4.tar.gz.asc) was verified against the same primary key. The archive SHA-256 is `a5ac5838df392c793e98170ff86b4de01d85e9ac11a6471e5c8b6b60c83fc6c7`. The app checks all four Linux files against digest pins in desktop/tor.cjs before each startup. The GeoIP data and Tor, OpenSSL and libevent notices are shared between platforms.
