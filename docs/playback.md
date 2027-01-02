# Playback, tracks, and subtitle rendering

MEDIA! chooses the least expensive playback path the current client can actually decode. Direct play stays first, HLS remux is used when only the container or audio needs changing, and a full HLS transcode is reserved for incompatible video, external bitmap subtitles, or an explicit quality tier. Android TV app 1.5.69 decodes embedded PGS and VobSub directly in Media3, keeps the native subtitle layer visible after playback becomes ready, and preserves the signed active profile cookie on native media, subtitle, and playback progress requests.

## Dynamic client capabilities

On web and web-based TV views, the player probes the current runtime before loading stream metadata. The probe checks:

- Video codecs through `HTMLVideoElement.canPlayType`, `MediaSource.isTypeSupported`, and `MediaCapabilities.decodingInfo` when available.
- Audio codecs with the same native tests, including AAC, AC-3, E-AC-3, DTS, TrueHD, FLAC, Opus, Vorbis, and PCM.
- Container support for MP4/M4V, MOV, WebM, and Matroska when the browser reports it.
- Native HLS support and Media Source availability.

The result is serialized as a versioned capability report and sent with `GET /api/stream/:fileId/info`. The server validates and clamps the report, then resolves `originalPlaybackMode`, `directPlayAudioSupported`, and `directPlayVideoSupported` for that client. Older clients or requests without a report continue to use the conservative static allowlist.

Native Android TV playback continues to use ExoPlayer's native codec path, which can decode formats a WebView cannot.


### Native Android TV buffering

Android TV sizes ExoPlayer's buffer from available heap and system memory. Original 4K streams start buffering at the saved playback position and normally need 8 seconds of video. On a slower connection, the TV can wait up to five extra seconds for more video, but stops waiting for the extra reserve 15 seconds after the player starts preparing the stream. It then continues filling the buffer during playback. A refill mid-movie can also build a larger reserve without making the viewer wait indefinitely. On devices with enough memory, UHD keeps a 160 MB allocator floor for large HLS segments and can buffer a minute or more within its byte limit. Low-RAM devices remain capped at 24 MiB. Starting with Android TV app 1.5.47, original 4K playback can read the next range in parallel and use a longer forward buffer when both the app heap and system memory have room. Android TV app 1.5.69 keeps up to three adjacent ranges in flight and refills both queued ranges as soon as one moves into the player buffer, so the network connection stays productive while cached bytes drain. Cropped and scope 4K sources with a long side of at least 3800 pixels use the same UHD buffer path. The TV reserves 24 MiB outside ExoPlayer's allocator for those ranges. The time cap can grow to 96 seconds, but the byte cap still stops loading earlier when needed. The startup threshold and memory limits under pressure stay the same. Progressive reads use bounded HTTP ranges with a 20 second socket read timeout and a 25 second budget across active I/O calls. Intentional pauses while the playback buffer is full do not count. When native recovery restarts an HLS stream at the current position, MEDIA! stops the superseded remux session first so old encoders do not compete with the replacement.

Direct 4K playback tops up earlier once there is both time and memory to refill. A slow refill can continue as long as playable video is arriving. Short underruns no longer start a second stream that sends the same 4K video. On Android TV, an original stream stays on Direct Play after a decoder or buffer error instead of switching to HLS mid-playback. The updated Media3 extractor handles HEVC segment boundaries when HLS is selected explicitly.

## Watch parties on the web

1. Play a movie or episode in the web player and select **Watch party → Start watch party**. The video pauses at your current spot.
2. Copy the invite link and send it to your guests. They open it in a browser, sign in if your server requires it, and select **Join party**. A browser may ask them to select **Play to join the host** before it can start video with sound.
3. Check the guest count in the invite dialog or player toolbar, then press Play when you’re ready. Guests follow your play, pause, and seeks, including if they join after you start. Everyone can choose their own volume, subtitles, and quality.

![The host sees two guests connected under the invite link; a guest sees the Join party screen.](../packages/site/public/screenshots/web-watch-party.webp)

Guests need to be able to reach your MEDIA! server at the address in the invite. The link does not grant login or bypass profile restrictions. Everyone streams the video from your server, so make sure it has enough upload bandwidth and encoding capacity.

A party covers one movie or episode at a time and is available in the browser. The count shows guest players connected now, excluding the host and anyone who has only opened the invite. An unexpected disconnect can take about 30 seconds to clear. Keep the host tab open to stay in sync. **End party** closes the invite for everyone. Closing the host tab or restarting the server also ends the party.

## Audio tracks

Every audio stream reported by `ffprobe` is listed in the player. The desktop web player shows an audio button only when the file has more than one selectable track. Android TV exposes the same tracks in its Audio drawer. Before original playback starts on Android TV, MEDIA! chooses a compatible embedded track when the file's primary track may need an unavailable hardware decoder. For example, an English AC3 5.1 track is preferred over a TrueHD primary track so the original video can stay on Direct Play. The Direct Play audio menu hides tracks the TV cannot switch without transcoding, and the native player rejects unsupported overrides before they reach MediaCodec. A rejected switch leaves the current audio playing on the original stream instead of falling back to HLS.

When transcoding is enabled, selecting another track restarts at the current position with the chosen stream:

- H.264 video is copied into HLS with the selected audio converted to stereo AAC.
- HEVC video is copied when the client reports HEVC support; otherwise it is transcoded at the source-matched tier.
- Non-copyable video is transcoded at the source-matched quality.
- On native Android TV direct play, ExoPlayer can switch an embedded track in place when its bridge supports it.

## Theme music

Open **Settings → Playback → Theme music** to enable or disable web theme music and choose its default volume. The preference is stored per browser or device. When enabled, a title with theme music fades in at the chosen volume on its web media page, then fades out automatically. Disabling theme music also skips theme prefetching.

## Text and styled subtitles

MEDIA! accepts external, embedded, and online text subtitles:

- SRT and WebVTT.
- Embedded SubRip and MP4 `mov_text` tracks.
- ASS and SSA styled dialogue.

ASS/SSA is converted into styled WebVTT rather than flattened to plain text. The converter preserves timing, bold, italic, underline, strikeout, authored colors and transparency, font family, font size, alignment, and `\pos` placement where the WebVTT output can represent them. SRT `<font color>` markup is mapped to WebVTT classes. The web overlay renders those classes, inline emphasis, and cue placement directly so styling survives in the DOM overlay and in native TextTrack rendering.

Subtitles default to Small with white text and an outline. User appearance settings still control overall size, font, color, opacity, background, and edge treatment unless the authored subtitle supplies a more specific style. The web DOM overlay renders the full generated style set; native player support for advanced WebVTT CSS classes can vary by platform.

Online subtitle search ranks results against the selected video before showing them. An OpenSubtitles file-hash match is marked **Exact file match**. Other results are scored by release name, source, resolution, video codec, edition, release group, and the frame rate reported by the provider; results with a conflicting frame rate are labeled and moved to the bottom. The picker shows matches in ranked order with confidence badges and explains the evidence. Every returned option is rendered in one list. When none of the results is a strong match, the heading shows **No strong match found · N options available**, and Android TV resets the list to the top and focuses the first option so it can be selected with the remote. Search and track-list responses are never cached, so a previous empty response cannot hide a new result or a downloaded subtitle. Providers do not return subtitle duration before download, so a recommendation is still an estimate until you try it.

After a subtitle downloads, MEDIA! compares its last timed cue with the video runtime. The picker displays a warning when the subtitle ends far earlier or runs well past the end of the video, which can indicate a different episode, cut, or frame rate. The check allows a credit-sized ending gap. It does not detect a small constant timing offset, so use the player's subtitle timing controls for fine adjustments.

## Bitmap subtitles

Bitmap subtitle codecs cannot be represented as WebVTT text. MEDIA! detects these formats and exposes them as explicit bitmap tracks:

- Embedded PGS (`hdmv_pgs_subtitle`), DVD/DVB subtitles, XSUB, and VobSub.
- External PGS `.sup` files.
- External VobSub pairs with matching `.idx` and `.sub` files.

On Android TV app 1.5.69, selecting an embedded PGS, VobSub, or DVB bitmap track enables Media3's native subtitle renderer on the existing Direct Play stream. Media3 wraps parsed subtitle tracks in a generic cue format and keeps the original bitmap codec in the track metadata; the TV app now reads that codec before applying the native track override and keeps the subtitle layer visible after playback becomes ready. Embedded bitmap selection does not require transcoding when the TV supports native decoding. This keeps original 4K video and audio running without starting an HLS transcode.

For external bitmap files, web playback, and older Android TV builds, selecting a bitmap track starts an HLS transcode at the current position and burns the bitmap into the video with FFmpeg's overlay filter. The selected stream is marked on the HLS session, and hardware encoders receive the same filtered input as the CPU encoder. Bitmap burn-in needs transcoding enabled; the player explains this instead of silently hiding the track.

Bitmap burn-in has intentional limitations:

- Timing and positioning are baked into the encoded video, so the in-player subtitle offset controls are hidden.
- Burn-in selection or clearing restarts the stream at the current playback position. Native embedded bitmap switching does not restart.
- Burned bitmap output goes through the normal CPU or hardware H.264 encoder path. Burn-in startup waits for one verified segment and gives CPU encoding a longer startup window.

## Intro and credits detection

MEDIA! checks IntroDB before local analysis when a title has an IMDb ID. TMDB details persist that external ID for movies and shows, and library scans backfill IDs missing from previously matched titles. The anonymous IntroDB lookup sends only the IMDb ID and, for TV, the season and episode number. IntroDB timestamps take priority over embedded chapters and local detection. The web player uses submitted intro and recap markers for Skip intro, and outro markers for Skip credits. When a post-credits scene is marked, the web skip ends at that scene. Manual marker overrides remain highest priority. Missing submissions or an unavailable API fall through to the local logic below.

MEDIA! learns intros locally from each TV season separately. Shows that change their theme music or opening length between seasons keep an independent intro match for each season. Embedded chapter names such as Intro, Opening Credits, and End Credits are checked when IntroDB does not provide a timestamp for that segment.

Movie credits detection scans the final part of the file for a sustained drop in motion, picture changes, and audio energy. It favors precision: a short quiet scene followed by several minutes of story is ignored. When a recognizable post-credits scene follows the credits, Skip credits jumps to that scene instead of the end of the file. Episodes use embedded credits chapters when they are present and do not run the movie credits scan.

Movie credits inference samples the final 10% of the file, capped at 15 minutes. Intro matching samples the opening 15% of each episode first, up to 8 minutes, then retries with a wider 30% window, up to 15 minutes, for episodes that did not match. It compares several representative episodes per season with quarter-second audio alignment, then grows each matched episode's start and end independently so different cold-open lengths and intro durations are handled.

For recap-style shows whose clips change every episode, such as Dance Moms, a season with no recurring audio intro falls back to reading the opening on-screen lower-thirds. Text such as PREVIOUSLY ON and COMING UP is confirmed with OCR, and the pre-roll block is saved as the episode intro. This OCR fallback uses Tesseract when it is available and is included in the Docker image.

Analysis runs in the background, one file at a time, at low process priority. It pauses while media is streaming and throttles itself during thumbnail work. The player highlights detected intros and credits on the seek bar. On Android TV, Skip theme appears automatically when the intro starts. It takes focus if the seek bar is hidden, so OK skips straight to the end of the theme. The focused button fills with accent color and shows the destination time, and skipping does not open controls that were hidden. The prompt fades once 25% of the title has played. When episode credits start, the animated next-episode card offers Play now and Cancel. Back dismisses the card. If a scene follows the credits, the card waits for your choice and does not auto-advance. Movies and the last available episode do not show a next-episode card. The preview and playback share the same ordered episode list and release-aligned title, so an inserted special cannot make them point at different episodes.

Completed IntroDB checks and local marker results are stored per file in the catalog database. Restarts and upgrades resume only unfinished or changed files. Regular staged installs share the original install's data directory, and Docker installs keep the same database in the mounted `/data` volume.

## Background job progress

Open **Settings → Playback → Background jobs** to see live progress for background media work. IntroDB lookups run as the first pass for every title with up to five HTTP lookups in parallel, then unresolved movie credits, episode credits, and season intros enter the sequential local queue. The dashboard refreshes every few seconds while visible and running, backs off when idle, and pauses in hidden tabs. It shows:

- IntroDB lookup progress across movies and episodes, followed by movie credits, episode credits, and season intro counts for the remaining local work.
- Progress survives restarts and upgrades on both regular installs and Docker volumes, so completed work is not thrown away by application updates.
- The title currently being analyzed and its stage, such as checking IntroDB, checking embedded chapters, sampling audio, analyzing picture, or matching intro music.
- Timeline preview sprites, including completed files and frame progress for the sprite currently being built.
- Whether a job is running, waiting, paused for playback, or up to date.

Background work pauses while a stream is active and resumes automatically after playback finishes.

## Playback activity dashboard

Open **Settings → Playback → Playback sessions** to see open playback across profiles together with live HLS activity. The dashboard refreshes every three seconds while playback or encoding is active, backs off when idle, and pauses in hidden tabs. It shows:

- Browser and Android TV watch pages that are open across configured profiles, including paused playback, newest heartbeat first, with an explicit Playing or Paused label and the profile badge when profiles exist. Open titles appear even before their first saved progress row.
- Watch percentage, time left, next-episode state, poster artwork, and last heartbeat for each title. Titles without saved progress start at 0%.
- Recent progress-only activity from older clients for 30 seconds, so compatibility is kept during a rolling update.
- An explicit `Transcoding`, `Remuxing · not transcoding`, or `Not transcoding` label on every watching row.
- Matching encoder details for active work, including quality, CPU or hardware encoder, selected audio track, burned bitmap subtitle, encoding progress, elapsed time, and fallback details.
- Standalone active transcode/remux rows when an encoder session has no saved watch progress yet.
- A Stop action for one session or all active sessions, plus a short in-memory history of recently completed, failed, or stopped sessions.

The combined view is restricted to Owner and Adult profiles. Kids profiles receive no dashboard view and the server rejects the API request with HTTP 403. Direct play and native in-place audio switching do not start an encoder, so current titles without a matching HLS job are labeled `Not transcoding`. Device presence closes immediately when a watch page exits and expires after two minutes without a heartbeat so an abandoned device cannot stay listed. Session history and presence are kept in memory and reset when the MEDIA! server restarts.


## Server restarts and TV reconnects

The Android TV shell treats a main-frame connection failure or temporary HTTP response (404, 408, or 5xx while the server is restarting) as an unavailable server instead of presenting the web app's error page. It dismisses the startup splash and shows a native dialog with **Try again** and **Change server** actions.

Once the TV web app is already running, API transport failures and gateway 502/503/504 responses switch it into a full-screen connection state. The state:

- Marks the TV shell boot-ready so it can paint even while authentication is waiting on the unreachable server.
- Raises the WebView over native ExoPlayer so the message is visible during playback.
- Owns D-pad focus until Retry is pressed, keeping the old page out of the remote's focus graph.
- Retries `/api/auth/status` automatically with 1.5s, 2.5s, 4s, then 5s backoff.
- Reloads catalog and settings routes after recovery so stale failed views are replaced with fresh data.
- Recovers watch routes in place so never-uploaded progress and an active player are not reloaded unnecessarily.
- Exposes native **Server settings** when the APK provides the account bridge action.

Browser offline/online events trigger the same state immediately, and hls.js network recovery exhaustion reports the connection failure after its own retries are spent.
