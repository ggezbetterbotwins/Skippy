# Skippy 0.8.0 for Windows and Linux x64

Voice, video, screen sharing, text and photos with no Skippy account. Choose **Group call**, **Open Stage** or **Moderated Stage**. Your optional local profile needs no sign-up, password or email. This unsigned release has not been independently audited or certified. It cannot guarantee anonymity or uninterrupted service. Avoid high-risk use.

## What changed in 0.8.0

**Preview release.** This version received a source and packaging review. It has not been run or tested. Tests reported for earlier versions do not establish that the new attachment protocol works.

- Attach a GIF, MP4 or WebM, play it inline, browse Media or save a local copy. Large attachments travel in paced encrypted chunks. All peers must update to 0.8.0 before connecting.

<img width="1152" height="778" alt="image" src="https://github.com/user-attachments/assets/77a113fd-cbfe-4e82-9f6c-e1b2da66ec50" />
<img width="1149" height="780" alt="image" src="https://github.com/user-attachments/assets/ab31fae8-05c6-4a94-957b-32416bdb9f70" />


## Existing features

- Windows and Linux x64 share the same room protocol, camera controls and screen picker.
- **Direct internet** is an optional encrypted UDP mode for people willing to reveal their IP addresses to other peers. Tor remains the default. There is no automatic switch between them.
- Camera and screen broadcasts use encrypted VP8 frames. Group members can share both together. Stage reserves both broadcasts for the host.

## Upgrade together

**Windows x64** — Extract the complete ZIP to its own folder and run **Skippy.exe**.

**Linux x86-64** — Use a recent glibc desktop with GTK 3, PulseAudio or PipeWire with PulseAudio support and a working user namespace sandbox. Ubuntu 24.04+ and Debian 13 are the intended package targets. ARM and musl builds are not included.

- On Ubuntu or Debian, open a terminal in the download folder and run `sudo apt install ./skippy_0.8.0_amd64.deb`. Launch Skippy from the applications menu or run `skippy` as your normal user. If AppArmor blocks user namespaces after installation, restart the computer to load the included profile for `/opt/Skippy/skippy`.
- For a portable copy on a system that allows unprivileged user namespaces, extract into a fresh user-owned directory with `tar -xzf Skippy-linux-x64.tar.gz` and run `./Skippy/skippy`. Keep the folder together. The portable copy needs the same system libraries as the Debian package. Never run as root or disable Chromium's sandbox.
- Unlock GNOME Keyring or KWallet before launching to save or open profiles and contacts. Skippy refuses basic text storage. Temporary guest identities work without saved credentials. A profile encrypted on Windows cannot be copied directly to Linux. Use a new local profile.
- If voice is silent, check your desktop sound settings and microphone permissions. Use headphones and select the correct input in **Voice settings**.

**Both platforms** — No separate Node or Tor installation is required. Everyone should update and obtain new invites. **Remove any router forwarding and unnecessary firewall exceptions left over from older versions.** Tor needs no forwarded ports. Previously exposed IPs cannot be retracted.

## Choose a room

| Room | Seats including host | Who can talk | Text and photos | When the host leaves |
| --- | --- | --- | --- | --- |
| Group call | 2–8 | Everyone | Everyone | Connected peers elect a host |
| Open Stage | 2–20,000 configured | All members can unmute | Host announcements | Prepared standby takes over |
| Moderated Stage | 2–20,000 configured | One mic at a time | Host announcements | Prepared standby takes over |

**Both Stage modes are experimental.** The 20,000 limit sets the seat budget. Real-time operation with 10,000+ callers over Tor remains unverified. Voice delay, congestion and quality depend on the slowest relays. Simultaneous voices overlap and may be impossible to distinguish. Everyone needs a separate invitation. Large rooms take time to admit. Update everyone to 0.8.0. Stage checks the media protocol during admission. Older Stage builds cannot join.

## Personalize Skippy

Use **Edit profile** on the home screen. Set a display name and an optional 96-character bio. Pick one of six avatars or choose a JPG, PNG, GIF or WebP under 8 MB. Skippy crops a square thumbnail on this PC and re-encodes it as a small JPEG. Room members receive the thumbnail. The original file stays on your device.

For a speaking avatar, choose an animated GIF. Select **Preview speaking animation**, then **Save profile**. Skippy extracts a maximum of 16 frames using the renderer’s [ImageDecoder](https://developer.mozilla.org/en-US/docs/Web/API/ImageDecoder/decode), and shares a compressed JPEG grid and bounded frame durations. The original GIF is never forwarded. GIFs are limited to 2048 × 2048, 240 source frames and 64 million decoded pixels. Short, simple loops look best. Frames can be skipped or retimed to fit.

The first frame stays still while idle or muted. The picture animates with detected voice activity and settles after a short pause. Reduced motion settings can disable animation. Group calls show local and remote speaking avatars to voice participants. Moderated Stage shows the speaker. Open Stage shows you and the host. A host using an animated avatar signals activity in the signed downstream mix. The mixed audio does not identify every other individual voice. Avatars in old messages stay still. The dice also removes the GIF from your temporary identity.

**Save profile** stores those details locally and loads them the next time you open Skippy. The profile is separate from your optional contact key. OS-backed encryption protects the file `profile.v1` under Skippy’s application data folder. Backups and programs running under your login can still be a risk. There is no account recovery or cloud sync.

- Use the dice before joining to pick a temporary nickname and clear the shared photo and bio for this session. Choosing a new nickname alone keeps your photo and bio. Anyone who sees a repeated profile can recognize you.
- Use **Edit profile → Load saved profile** to restore your saved identity or **Delete saved profile** to remove the local copy. Previously shared messages and attachments remain with other members.
- Click a visible member in a room to see their profile and session key. Profiles are self-chosen. Verify identity separately. Group calls show all members. Stage limits the visible list to you, the host and a designated speaker where applicable.

## Meet on the internet

1. Choose **Private internet · Tor** on both devices. This is the default. Start one private room per operating system profile at a time. Your internet provider may see that you are using Tor.
2. The host chooses a nickname, room name, type and seat limit, then **Create room**. The first connection can take several minutes. Tor starts only when creating or joining a private room. Wait for the room to open.
3. The guest chooses **Join a room** and sends **Copy key** to the host through an authenticated private channel. The guest key has no address. Keep that window open.
4. The host chooses **Invite people**, pastes the guest key and creates a one-time invite. Send it privately to that guest. Each guest needs their own invite.
5. The guest pastes the encrypted invite in the same window and chooses **Join room** within 10 minutes. A newly created onion address can take time to become reachable. If a join fails, check your clock and Tor accessibility, then ask for a new invite. There is no direct internet fallback.
6. Send a message in **General** with Enter. Use Shift+Enter for a line break. Use the paperclip for media and check the preview before sending.
7. Choose **Join voice** to listen. Unmute to enable microphone capture. Muting stops capture. Use the red phone to leave voice and the exit icon beside your name to leave the room. Expect more voice latency than a direct call, including delays during photo transfers or network congestion.

**This computer only** connects windows on the same machine over IPv4 loopback. Each needs its own local UDP port. This is for testing without Tor.

## Direct internet for trusted peers

Select **Direct internet · IP visible** on both devices and confirm the warning. Direct skips the Tor route and may reduce delay. Everyone you connect to can observe your IP. Members exchange peer addresses to form links and prepare for handoff. Encryption protects the content. It cannot stop peers from sending unwanted traffic to the address.

1. The host enters their public IPv4 address from their own router or provider, along with a UDP port from 1024 through 65535. Skippy does not contact an IP lookup service. If needed, forward just that UDP port to the same port on this PC and permit that port in the firewall while hosting. Remove the forwarding and firewall exception afterward. Skippy does not change the router or firewall for you.
2. Exchange the guest key and sealed invite privately as above. Guests can leave the local UDP port empty. Check the sender before using a code. Direct invites contain an encrypted endpoint, and choosing Direct authorizes connections to other public peer endpoints in that room.
3. NAT mappings and firewalls may prevent links between guests, new invites after handoff or a relay accepting incoming traffic. A guest uses the public endpoint observed by its inviting peer. If your router shows a private or carrier-grade NAT address, or a link never completes, choose Tor on both sides and issue a new invite. There is no DNS, IPv6 or public relay fallback for Direct.

## Attach a photo, animated GIF or video

In General or Stage Announcements, click the paperclip, drag a file onto chat or paste a file from the clipboard. Review the preview and add an optional message. Press Enter or click Send. Only the Stage host can post. An attachment is part of the chat history. Live camera and screen sharing use separate controls.

- **Photos.** JPG, PNG and WebP inputs up to 15 MB are scaled to at most 1800 pixels on the longest side and re-encoded as JPEG. Animated WebP is treated as a still.
- **Animated GIF.** Up to 8 MiB, 4096 pixels per side, 4,194,304 pixels per frame, 500 frames and 160 million canvas pixels across frames. Reduced motion starts GIFs hidden. Click Play GIF to show them or Hide GIF to stop displaying them.
- **Video.** Up to 8 MiB per MP4 or WebM. The preview requires a readable video track and at most 4096 × 2160 pixels in total. Codec support varies. Try WebM with VP8 or VP9 if an MP4 cannot be previewed. Use the inline player for playback, seek and volume.
- **Privacy.** GIFs and videos are sent as original files. Remove private location, device, comment and creator metadata before attaching them. The file picker does not send the original path or filename separately. Do not send sensitive content. Anyone in the room, including later arrivals, can retain a copy.
- **Media.** Select Media to browse attachments. Save opens a native dialog for a new file. Exported files remain on disk after you leave and no longer have Skippy’s link encryption. The app does not open files in an external player. Format checks are not a malware scan.
- **Delivery.** One attachment per message. Stay connected until the transfer finishes. The transfer indicator shows local activity, not confirmation from everyone. Tor and multi-hop Stage relays can take several minutes. Interrupted transfers can fail. The latest 100 posts share a 12 MB limit measured after base64 encoding. One large video can evict older posts. Nothing is stored on a central server.

## Camera and screen sharing

Use **Camera** to start the default webcam and **Share screen** to select a window or display. Both work independently of the microphone. Sharing goes to all connected members, including later arrivals. Hide notifications and sensitive information. Click a video to enlarge it and press Escape to return. **Stop camera** and **Stop sharing** end each stream independently. Leaving voice or muting the microphone does not end video. Leaving the room ends both. System audio is never requested.

On Linux, Wayland may show the desktop portal before Skippy asks for confirmation. A working PipeWire session and a desktop screen capture portal are required on those systems. If a picker is unavailable, check your desktop permissions. See [Electron desktop capture](https://www.electronjs.org/docs/latest/api/desktop-capturer).

Live streams stay out of chat history. Members may still record it. Skippy sends live VP8 frames through the authenticated call links. Stage viewers check the current host’s signature before relaying frames. A replacement host must start their own broadcast. Video uses lower resolution and frame rates on Tor. Slow links can cause freezes, dropped video or voice interruptions. If voice breaks up, stop screen sharing or video first.

## Voice settings

Open **Voice settings** during a call to adjust playback, individual speaker volume and microphone gain from 0 to 200% in 5% steps. Start low. Amplification can clip or sound very loud. Setting mic gain to zero still leaves the microphone open. Use the mic button to stop capture.

Group calls and Moderated Stage let you select an input device, Opus bitrate (16, 24, 32, 48 or 64 kbps), echo cancellation, noise suppression and automatic gain. Some devices appear only after you first unmute. Changing device, bitrate or processing mutes an active microphone. Unmute again when ready. Settings reset when leaving the room.

**Open Stage** offers master volume, mic gain, device selection and processing. The shared mix uses a fixed 16 kHz sample rate. You cannot independently turn down one voice after it has been mixed. Use headphones to limit acoustic feedback.

## Optional contacts

- **Contacts → My key → Create or show my key** creates a reusable public key. Send it privately. Your friend can use **Contacts → Add**, then select your name under **Invite people → Contacts**. On your side, check **Use my saved contact key across sessions** before joining with that invite. You still need the host to send the encrypted invite. There is no online directory, presence tracking or automatic delivery.
- A regular guest key works only for the current session. Keep using the default temporary keys for unlinkability between invites. Anyone who sees a repeated key, including a Stage relay handling the invitation, can associate those sessions. A reusable key does not identify a real person. Verify it separately.
- **Contacts → Import** accepts up to 50,000 total contacts. Use a UTF-8 text file up to 8 MB or paste the list. Use one name and reusable public key per line, separated by a comma or tab, without headings or quotes. Existing keys are skipped. Search by nickname or key. Your original import file and clipboard can contain plaintext.
- Contacts and the optional personal secret are saved in `contacts.v1` under Skippy’s application data directory. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses Windows DPAPI or your Linux desktop keyring. Programs running under your login may access the data. Skippy refuses to save if encryption is unavailable. Use one window at a time for contact changes. **Remove my saved key** under **My key** removes it from the current book without deleting contacts. Invitations for the old key will stop working here. Copies in backups may survive.

## Using Stage

Choose a Stage mode and seat limit. The default is 12,001 including the host. Join voice to listen. Every microphone starts muted. Only the current host posts text and attachments in Announcements.

### Open Stage

Everyone can unmute at once without asking the host. The open mic total is an estimate based on periodic reports. Each PC can relay while muted or outside voice. Only unmuting enables local capture.

Skippy connects participating devices in a tree. Every node combines its mic with the streams arriving from its neighbors. Each outgoing stream excludes the audio received on that edge. Your own playback excludes your mic. Each peer can have one parent, six active downstream peers and extra encrypted standby connections. Each 20 ms audio block carries 320 mono samples with a shared scale. Skippy signs one or two consecutive blocks together, binding the mix to the room, destination and sequence numbers. Each recipient checks the signature and discards duplicates before mixing. Two-block packets cost about 145 kbps per direction per busy link before transport and Tor overhead. Voice traffic can be substantial. Under congestion, playback drops old data to bound delay. The Tor queue allows 14 incoming blocks on a busy relay and 28 on a leaf. Extra buffering can trade fewer drops for longer delays.

**Incoming audio · 5s** shows local playback blocks and the highest number of other microphone streams reported in any one mixed block over the last five seconds. At 50 blocks per second, steady audio gives about 250 blocks. This is separate from the room’s open mic estimate. Silence, buffering and dropped data affect the numbers. Peer-reported input counts are estimates. Skippy keeps these measurements locally in memory.

**Trusted relays hear the audio and can change a mix.** Each mix is authenticated by the sending peer. The original speaker’s signature cannot authenticate a transformed mix. For individually signed speaker frames, choose Moderated Stage. For separate encrypted streams and individual volume controls, choose Group call. No mode can stop a participant from recording audio.

### Moderated Stage

The host starts with permission to speak. A listener can **Raise hand** after joining voice. The host chooses **Pass to** beside a name or **Take mic back** while listening. The new speaker must unmute. If a speaker disconnects, reclaim the mic. Requests expire after a minute. Only 24 pending hands are retained per relay. A request can be dropped under load. A host-signed grant selects the speaker. Each receiving peer checks the speaker’s Ed25519 signature and increasing sequence number on each Opus block before playback or forwarding.

### Stage invitations and handoff

Invite the first few listeners and let them connect before issuing more tickets. Reservations expire after ten minutes. Allocation is limited to about two per second after an initial burst. A relay may temporarily have no free seats. Stage applies revocation through connected cooperating peers. Reissuing on a different branch can leave an earlier reservation active. Exchange the host’s complete **skippy3** invitation privately. The guest checks the delegated ticket against the host key inside that invitation.

Wait for **Host handoff ready** before leaving. The host nominates a participant with no downstream relays using the lowest fresh random session key among reported eligible leaves. This assumes cooperating clients. The host signs the plan and the standby builds encrypted links to the first level of the tree. The ready indicator checks those links and a signed receipt from the standby for the current grant and retained history. It can change as new guests or photos arrive.

On host loss, the designated peer takes over. A standby deeper in the tree waits for a majority of first-level branches to report host loss. Other members keep their room session, voice settings and in-memory history. The new host can issue fresh invitations. Branches compare retained messages to repair missing photos. Recent history remains subject to the 100-post and 12 MB limits.

### When a relay leaves

A relay distributes a signed recovery plan to its upstream peer and immediate downstream peers. The replacement is a leaf of that branch. **Recovery routes ready** means the neighbors acknowledged the plan and the replacement signed its receipt. Give the app time to prepare again after membership changes. If a link breaks unexpectedly Skippy first gives the same pinned session a short chance to reconnect. If the relay has gone, affected neighbors reconnect to the nominated leaf using authenticated connections on the selected network. The replacement takes the relay’s seat and forwards the surviving subtrees. History and voice settings stay in memory while links recover. The replacement requests missing history.

**Recovery is best effort.** These mechanisms cover individual failures in a prepared, cooperating tree. Gaps are possible while a failure is detected, a new onion circuit forms or missing state is fetched. A relay leaving before readiness, simultaneous failures, a missing replacement or a partition may still split the room. Keep the app open while it repairs. A stranded participant may need a fresh invitation. A failed local Tor service still ends the local room to prevent accidental direct connections. No peer can recover a photo that never reached another device. Relays can block traffic and a dishonest participant can bias the election. History disappears when everyone leaves.

## What other people can see

- **Tor room members** receive fresh onion service names and session keys in private rooms. The Skippy protocol does not send their real IPs to each other. In a group call, the host introduces peers and shares recent signed history. Once connected, each pair has an encrypted link through [Tor onion services](https://community.torproject.org/onion-services/overview/). No central Skippy server, account, public room directory, DNS lookup of peer addresses, direct UDP fallback or Tor exit node is required. Tor relays are intermediaries.
- **Network observers** may see traffic timing, sizes or Tor use. Your first Tor relay sees the IP connecting to it. Tor cannot guarantee resistance to traffic correlation, compromised devices or identity disclosures through speech, images, text or the service used to exchange invites.
- **Guests** can record conversations and retain or forward what they receive. Each peer keeps up to 100 posts and 12 MB of encoded attachments in memory. New guests receive this history. Skippy discards its app copy on leave. Clipboard history, screenshots, OS caches, swap and crash dumps can persist. Tor keeps its working state, including guard selection and directory caches, in the local app profile. Onion keys are temporary.
- **Trust** depends on your invite exchange. [Sealed boxes](https://doc.libsodium.org/public-key_cryptography/sealed_boxes) encrypt the invitation for the guest. The initial sender is not verified by a sealed box. Verify who you are talking to before sending or using a code. Nicknames are unverified. Hover over names to compare session keys over a trusted channel. In group calls, reissuing for the same key replaces previous admission. **Revoke all unused invites** stops pending admissions. Neither expiry nor revocation disconnects a current member or erases information already received.

## Group call host handoff

The crown identifies the current host. Connected peers retain their encrypted links and already received photos if the host leaves. Fresh random public keys determine the next host by ascending order. This assumes cooperating clients with the same view of the remaining peers. Wait for links to finish connecting before leaving. Network splits or simultaneous failures can separate the room. In a Tor room, a new host issues new invites through their own onion service. When everyone leaves, the room ends.

## Defensive controls and limits

- Private mode creates a loopback-only TCP listener, launches the bundled digest-checked Tor daemon with networking initially disabled, uses [SAFECOOKIE and ADD_ONION](https://spec.torproject.org/control-spec/commands.html), and enables Tor networking only after local authentication and service setup. The temporary v3 service belongs to the controller connection. Each outbound connection goes to the local onion-only SOCKS5 proxy with a fresh isolation credential and a fixed virtual port. Addresses and invites are checked against the selected network. A daemon failure ends the room locally.
- [Noise XX and libsodium secretstream](https://github.com/holepunchto/hyperswarm-secret-stream) protect chat, photos, voice and video traffic between peers. [Secretstream](https://doc.libsodium.org/secret-key_cryptography/secretstream) authenticates a sequence of messages on each link. Skippy uses that channel for live traffic with no separate PGP keyring. The initiator checks the pinned session public key before sending a join secret. Text and attachments carry room-bound Ed25519 signatures through hypercore-crypto. The host is trusted for introductions. Electron uses a sandboxed renderer, context isolation, a restrictive content security policy, bundled assets and scoped permissions for voice, webcam and screen capture.
- Onion services request [Tor proof-of-work defenses](https://community.torproject.org/onion-services/advanced/dos/) and a three-stream limit per circuit. Skippy limits simultaneous connections, handshake lifetime, new connection rate, encrypted frame lengths before allocation, messages, message bytes and queue depth. It may drop audio, reject requests or close links under load. These are mitigations. Floods can still block a service or its network. See [OWASP denial-of-service guidance](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html).
- No auto-updater is included. Only run builds you trust. Update Tor, Electron and libraries before wider deployment. The bundled Tor version and provenance are in vendor/README.md. Checksums alone cannot authenticate a modified download without an independent trusted copy.

## Release status and earlier measurements

The measurements below are from earlier builds. The 0.8.0 build was prepared without executing runtime tests.

**Skippy 0.8.0 is a local preview with experimental Stage modes. Large-event production sign-off is pending.** No 10,000-person internet event was run. A release decision at that size requires a permissioned, multi-device trial with sustained audio, end-to-end delay, loss, device load, churn, branch recovery and handoff measurements. The app is unsigned. Independent security and privacy review is outstanding.

- On Windows, run `node tests/realtime.cjs` to measure wall-clock media using real encrypted IPv4 loopback sockets across six processes. It generates tones and uses no physical microphones. The default is 24 callers for 10 seconds. For the larger run set `$env:SKIPPY_LOCAL_CALLERS='101'` and `$env:SKIPPY_LOCAL_SECONDS='30'`. The local harness is bounded to 160 callers and 120 seconds. It never uses public relays.
- The initial 101-client run missed timing with a minimum 1,367/1,500 playback blocks. After batching and pacing changes, the same size passed with all 101 connected, minimum 1,495/1,500 playback blocks, maximum gap 151 ms and minimum 99.35% of expected input contributions. The test checks zero disconnects, at least 98% of scheduled sends, 95% of expected playback blocks, 90% of expected input counts, and a longest gap below 250 ms. Input coverage counts contributing streams in the mix, including silent samples. It does not measure comprehension or end-to-end latency.
- `$env:SKIPPY_DEEP_TEST='yes'` and `node --test tests/repair.test.cjs` exercise 55 local clients with ongoing audio. The test breaks an authenticated edge, checks a same-key reconnect, removes a relay with six children, removes a deeper relay, then closes the host. It checks photo retention and resumed playback among survivors. Failures are sequential with time for the next recovery plan.

## Development and verification

Use Node.js 24 LTS on Windows x64 or Linux x64. On Linux, ensure the bundled Tor binary is executable with `chmod 755 vendor/linux-x64/tor`. Keep the vendor folder. Run `npm ci`, then `npm start`. Installing dependencies requires network access.

- `npm test` exercises loopback peers, network restrictions, ticket handling, oversized frames, rate limits, offline Tor service creation, simulated SOCKS links, Tor failure, history, audio gating, repeated election, interrupted photo repair, mix-minus and signature checks.
- On Linux, `sh tests/direct-isolated.sh` exercises encrypted UDP for all room types inside a temporary network namespace with only a loopback interface. It checks handoff, photos, voice, video packet delivery and a fresh invitation. It requires unshare and iproute2.
- `npm run build` type-checks and builds the renderer.
- `node tests/desktop.cjs` after building tests a real Electron window with a synthetic microphone and webcam, selection of a generated test window, remote VP8 playback and stop controls, speaking GIF playback and freeze for two peers, profile save, reload, removal, contacts, a photo, handoff, rejoin and both Stage modes. It uses loopback ports 43577–43579 and an isolated profile. Set PACKAGED to 1 to test the portable build.
- In PowerShell, set `$env:SKIPPY_SCALE_TEST='yes'` before `npm test` to run longer offline checks. The local TCP test used 101 concurrent synthetic mics on one PC with simulated onion routing. All 100 surviving participants kept their voice state and the photo after host failure. A separate local test delivered 250 signed Moderated Stage frames to each of 100 listeners.
- An in-memory test with 12,001 simultaneous synthetic mic inputs sent 312,000 signed packets in 13 synchronized rounds. After propagation, each output accounted for 12,000 other inputs. These rounds took over a minute on the test PC. The test uses constant sample blocks, with separate tone tests of the mixing math. It skips real-time pacing, microphones, sockets, link encryption, Tor and playback. It establishes routing and arithmetic at this size. No live call of this size was tested.
- The separate `tests/tor-live.cjs` requires explicit opt-in via SKIPPY_LIVE_TEST=yes. Set SKIPPY_OPEN_STAGE=yes to test Open Stage. It contacts real Tor relays with two synthetic peers. This may reveal Tor use to your provider. Its test profiles stay under .checks. In one early Tor test the old five-block receive queue produced only 11 and 5 playback blocks out of 30. The current test checks at least 95% playback and a 95th-percentile delay of at most 1,000 ms on both sides. After the queue adjustment both local instances received 150 of 150 synthetic blocks on a live Tor circuit. Measured 95th-percentile delays were 357 and 343 ms from injection to the receiving mixer’s output, excluding hardware playback. The surviving instance took over and retained the photo. Actual circuits can perform much worse.
- `npm run pack:linux` builds the Linux tarball and Debian package with GNU tar, gzip and dpkg-deb. Extract the tarball under `release/0.8.0/` and run `PACKAGED=1 node tests/desktop.cjs` on a desktop with an unlocked test keyring. The Linux harness clears Playwright’s forced basic password store and checks the selected backend.
- `npm run pack` produces the Windows folder and ZIP under `release/0.8.0/`. Package from a clean directory. UI and runtime license files are included.

These checks do not constitute a penetration test, DDoS simulation, formal protocol verification, compliance certification or independent audit.

Copyright (C) 2026 @ggezbetterbotwins — Licensed under the GNU AGPLv3.
