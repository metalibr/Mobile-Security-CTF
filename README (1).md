# APK CTF — Reverse Engineering Write-up

**Target:** `ctf-app-release.apk` — a modified build of *Simple Music Player* (`com.simplemobiletools.musicplayer`, upstream v5.18.3) with CTF challenges added on top.
**Scope of this write-up:** the five flags I analysed end-to-end, plus supporting findings from a full triage of the APK.

---

## Environment & Tools

| Purpose | Tool |
|---|---|
| Static decompilation (Java) | `jadx-gui` 1.5.6 |
| Smali / manifest | `apktool` |
| Dynamic instrumentation | `frida` + `frida-server` (x86 emulator) |
| Device control | `adb` (Pixel 6 emulator, API 37) |
| Decoding | Python 3 / PowerShell one-liners |

**Host:** Windows (`C:\Users\Milleny\Documents\CTF`).

Key evidence captured during the work (included in this folder): `login_log.txt`, `applog.txt`, `monitor.log` (live 7-tap capture), `dump.txt` (`dumpsys` activity resolver), the Frida hook scripts (`hook_login.js`, `toast_hook.js`, `monitor_flags.js`, `watch_strings.js`, `hook_m3u.js`, …), `hidden_login.mp4`, `seven tap.gif`, `songs.db*`, and `patched.apk`.

---

## Summary of flags

| # | Challenge | Flag | Primary CWE |
|---|---|---|---|
| 1 | Hidden Login Screen | *(revealed on login — creds `music_adm1n` / `fl4g_m4st3r`)* | CWE-798 |
| 2 | Intent Redirection | `HTX{n3st3d_1nt3nt_r3d1r3ct10n_unl0ck3d}` | CWE-441 |
| 3 | Album-title Long Press | `CTF{album_logic}` | CWE-912 |
| 4 | Seven Album-art Taps | `flag{s3v3n_t4ps_0n_th3_4lbum_4rt}` | CWE-912 |
| 5 | Broadcast Notification | `flag{h1dd3n_br04dc4st_r3c31v3r_4db}` | CWE-925 |

---

## Methodology

Two techniques did most of the work:

1. **Attack-surface audit of the manifest** — enumerate every component marked `exported="true"` (or carrying an `intent-filter`). These are reachable from outside the app and are where externally-triggerable challenges live (login, intent redirection, broadcast).
2. **Sink-backward tracing** — every flag has to be *displayed* eventually, and Android has a short, closed list of display sinks: `Toast`, `AlertDialog.setMessage`, `Notification`, `Log`, `TextView.setText`. Searching those and tracing back to their trigger surfaces the hidden-gesture challenges (long-press, 7-tap).

A recurring note: **every** flag is stored as a small integer/byte array that is decoded at runtime (XOR, or a reversed string). A plain text search for `flag{` / `CTF{` / `HXT{` returns nothing — the obfuscation is trivial but it defeats naïve grep. **Obfuscation here is not encryption; every payload decodes in one line.**

---

## 1. Hidden Login Screen

**Vulnerability:** Hard-coded credentials behind an exported, undocumented login screen.
**CWE:** CWE-798 (Hard-coded Credentials), CWE-926 (Improper Export), CWE-656 (Security Through Obscurity).

**Location:** `com.simplemobiletools.musicplayer.ui.login.LoginActivity` → ViewModel `vd2`.

**Analysis**
- In the manifest, `LoginActivity` is `exported="true"` — a music player has no reason to ship a login screen, let alone an externally launchable one.
- `LoginActivity` holds no logic itself; it is an MVVM shell. Every input is forwarded into the `vd2` ViewModel (`e()` on each keystroke = format validation; `d()` on submit = the real check) and the Activity only *observes* `vd2`'s outputs. So the credential check must live in `vd2.d()`.
- `vd2.d()` builds both credentials at runtime:

```java
// username: byte array XOR 42  ->  music_adm1n
byte[] bArr = {71, 95, 89, 67, 73, 117, 75, 78, 71, 27, 68};
// password: a hard-coded string, reversed  ->  fl4g_m4st3r
String string = new StringBuilder("r3ts4m_g4lf").reverse().toString();
if (str.equals(decoded_username) && str2.equals(string)) { /* success */ }
```

**Decode**
```python
print("".join(chr(b ^ 42) for b in [71,95,89,67,73,117,75,78,71,27,68]))  # music_adm1n
print("r3ts4m_g4lf"[::-1])                                                # fl4g_m4st3r
```

**Reproduce**
```bash
adb shell am start -n com.simplemobiletools.musicplayer/.ui.login.LoginActivity
# enter: music_adm1n  /  fl4g_m4st3r  -> login succeeds and the flag is shown
```

**Fix:** Never ship credentials in the binary — authenticate server-side, or at minimum store only a salted hash in the Android Keystore. Set `exported="false"` and remove the debug login before release.

---

## 2. Intent Redirection (Confused Deputy)

**Vulnerability:** An exported proxy builds and launches an Intent from fully attacker-controlled input, with no destination check, reaching a protected (non-exported) component.
**CWE:** CWE-441 (Unintended Proxy / Intermediary), CWE-926 (Improper Export), CWE-940 (Improper Verification of Source of a Communication Channel).

**Location:** `.activities.ProxyActivity` (`exported="true"`) → `.activities.FlagActivity` (`exported="false"`).

**Analysis**
- The manifest shows the asymmetry: `ProxyActivity` is exported, `FlagActivity` is not. The flag lives behind the locked door.
- `ProxyActivity.onCreate` reads the `next_intent` extra and resolves it three ways — a full `intent:` URI (`parseUri`), a `package/class` string (`setComponent(new ComponentName(...))`), or a bare class name — then calls `startActivity()` with **no allow-list and no destination check**.

```java
Object obj = extras.get("next_intent");          // attacker-controlled
// ... "package/class" branch:
ComponentName cn = new ComponentName(str2, str3); // targets the class I name
intent.setComponent(cn);
startActivity(intent);                            // no check on destination
```

- `FlagActivity` being `exported="false"` only blocks **external** callers. `ProxyActivity` runs **inside the app (same UID)**, so it is allowed to open `FlagActivity` on my behalf — the classic *confused deputy*.
- `FlagActivity` decodes its flag with `^ 255`; the branch shown depends on whether the device has indexed audio (`HTX{...}` when audio is present, `HXT{...}` when not).

**Reproduce**
```bash
# watch the proxy resolve the payload:
adb logcat -s ProxyActivity
# fire it:
adb shell am start -n com.simplemobiletools.musicplayer/.activities.ProxyActivity \
  --es next_intent "com.simplemobiletools.musicplayer/.activities.FlagActivity"
# -> FlagActivity opens: HTX{n3st3d_1nt3nt_r3d1r3ct10n_unl0ck3d}
```
Equivalent payloads (same target, other branches): `".activities.FlagActivity"` (bare class), or `"intent:#Intent;component=com.simplemobiletools.musicplayer/.activities.FlagActivity;end"` (URI).

**Fix:** The exported proxy must not forward untrusted intents. Validate the destination against an allow-list of known-safe components (or drop the redirect entirely); never call `setComponent` / `parseUri` on external input. Note that `FlagActivity` was *already* non-exported — the bug is entirely the proxy handing out the app's own launch privilege.

---

## 3. Album-title Long Press

**Vulnerability:** Hidden functionality — a secret long-press gesture reveals a flag.
**CWE:** CWE-912 (Hidden Functionality), CWE-656 (Security Through Obscurity).

**Location:** `.activities.AlbumsActivity.onCreate` (long-click listener `j9`).

**Analysis** (sink-backward)
- Searching the display sinks lands on a `Toast` showing a decoded string.
- Tracing back: it runs inside an `onLongClick(View)` → the gesture is a **long-press**, attached to view `I0().m`.
- The line directly above identifies the view: `I0().m.setTitle(jpVar.b)` sets the title to the album/artist name — so `I0().m` is the **toolbar/title bar**. Gesture + target are read straight off two adjacent lines.

```java
I0().m.setTitle(jpVar.b);                        // this view's title = album name
I0().m.setOnLongClickListener(v -> {             // long-press on the title bar
    int[] iArr = {105,126,108,81,75,70,72,95,71,117,70,69,77,67,73,87};
    // decode XOR 42 -> CTF{album_logic}
    Toast.makeText(AlbumsActivity.this, decoded, 1).show();
});
```

**Decode**
```python
a=[105,126,108,81,75,70,72,95,71,117,70,69,77,67,73,87]
print("".join(chr(x ^ 42) for x in a))  # CTF{album_logic}
```

**Reproduce:** Artists tab → tap an artist to open `AlbumsActivity` → **long-press the album title** → Toast shows `CTF{album_logic}`. (Also recoverable statically by decoding the array — no interaction needed.)

**Fix:** Remove hidden/debug gestures before release.

---

## 4. Seven Album-art Taps

**Vulnerability:** Hidden functionality — a 7-tap gesture on the artwork reveals a flag.
**CWE:** CWE-912 (Hidden Functionality), CWE-656 (Security Through Obscurity).

**Location:** `.activities.TrackActivity` (touch listener `i31`, attached to the artwork `H0().l`).

**Analysis**
- `TrackActivity` attaches a reused touch listener to the artwork: `H0().l.setOnTouchListener(new i31(this, (byte) 5))`. (`i31` is an obfuscator-merged listener; the byte selects the behaviour.)
- The `i31` branch implements a tap counter:

```java
if (motionEvent.getAction() == 1) {                      // ACTION_UP = one tap
    if (now - trackActivity.i0 > 4000) trackActivity.h0 = 0; // reset if > 4s between taps
    trackActivity.i0 = now;
    int i6 = ++trackActivity.h0;
    if (i6 == 7) {                                        // on the 7th tap
        byte[] bArr = {121,115,126,120,100,108,44,...};   // 33 bytes, XOR 31
        new AlertDialog.Builder(trackActivity)
            .setMessage(new String(decoded)).show();
    }
}
```
→ Requirement: **7 taps within 4 seconds** of each other.

**Decode**
```python
a=[121,115,126,120,100,108,44,105,44,113,64,107,43,111,108,64,47,113,64,107,119,44,64,43,115,125,106,114,64,43,109,107,98]
print("".join(chr(x ^ 31) for x in a))  # flag{s3v3n_t4ps_0n_th3_4lbum_4rt}
```

**Reproduce:** Open a track → tap the album art 7× within 4s → AlertDialog shows the flag. Reliable via adb:
```powershell
1..7 | ForEach-Object { adb shell input tap 540 650 }
```
Live capture is in `monitor.log` / `seven tap.gif`.

**Fix:** Remove hidden/debug gestures before release.

---

## 5. Broadcast Notification

**Vulnerability:** An exported broadcast receiver performs a sensitive action with no verification of the sender, action, or any permission.
**CWE:** CWE-925 (Improper Verification of Intent by Broadcast Receiver), CWE-862 (Missing Authorization), CWE-926 (Improper Export).

**Location:** `.receivers.SystemEventReceiver` (`exported="true"`, action `com.simplemobiletools.musicplayer.SYSTEM_EVENT`).

**Analysis**
- Manifest red flag: a music player exposing a custom `SYSTEM_EVENT` receiver to the whole device. Legit receivers listen to real system events (boot, headset), not an invented action.
- `onReceive` validates **nothing** — it never reads `intent.getAction()` or any extra, and the receiver has no `android:permission`. It unconditionally decodes a 35-byte array (XOR 90) and posts it as a Notification.
- The string `SYSTEM_EVENT` appears **only** in the manifest — nothing in the app ever sends this broadcast. The receiver is dead code internally, reachable only by an **external** trigger (hence `..._4db`).

```java
public void onReceive(Context context, Intent intent) {   // no action/extra/permission check
    byte[] bArr = {60,54,59,61,33,50,107,...};             // 35 bytes, XOR 90
    // ... notificationManager.notify(79, notification);   // shows the flag
}
```

**Decode**
```python
a=[60,54,59,61,33,50,107,62,62,105,52,5,56,40,106,110,62,57,110,41,46,5,40,105,57,105,107,44,105,40,5,110,62,56,39]
print("".join(chr(x ^ 90) for x in a))  # flag{h1dd3n_br04dc4st_r3c31v3r_4db}
```

**Reproduce**
```bash
adb shell am broadcast -a com.simplemobiletools.musicplayer.SYSTEM_EVENT
# -> notification "System Event" drops down with the flag
```

**Fix:** Make the receiver `exported="false"` (or guard it with a signature-level permission), and verify the action/sender in `onReceive`. Use explicit intents / `LocalBroadcastManager` for internal events.

---

## Additional observations

- **Malware triage: clean.** The app is upstream Simple Music Player 5.18.3 with CTF code added. No `INTERNET` permission, no dynamic code loading, no SMS capability, no root/anti-analysis checks. The "purchase to unlock" dialog is the upstream donation prompt, not a CTF element.
- **M3U import flag — mechanism identified, broken in this build.** An imported `.m3u` with `#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,aW1wb3J0X2tleV8yMDI2"` (base64 → `import_key_2026`) triggers a key-derivation routine: `SHA256("import_key_2026") XOR SHA256("it0_m3u_i30_5ecr") XOR q[]` (see `calculate_flag.ps1`). The trigger fires correctly (confirmed via Frida, `hook_m3u.js`), but the embedded constants yield non-printable garbage rather than a valid flag — i.e. a shipped-build key mismatch. Trigger file: `hls_key_test.m3u`.
- **Obfuscation pattern.** All payloads are XOR arrays (keys seen: 42, 31, 90, `^255`) or a reversed string; R8/D8 full-mode renames library classes (e.g. `ViewModel`→`h35`, `LiveData`→`rz2`) and merges listeners into shared classes selected by a `byte` discriminator (`ta1`, `i31`).

---

## Remediation summary

| Finding | Fix |
|---|---|
| Hidden login (CWE-798/926) | No hard-coded credentials; authenticate server-side; `exported="false"`; remove debug login. |
| Intent redirection (CWE-441/940) | Allow-list the proxy's targets; never build intents from untrusted input. |
| Long-press / 7-tap (CWE-912) | Strip hidden/debug functionality before release. |
| Broadcast receiver (CWE-925/862) | Non-exported or permission-guarded; verify action/sender in `onReceive`. |
| Cross-cutting (CWE-656) | Obfuscation ≠ encryption. Keep secrets off the device entirely. |

---

*Write-up covers five fully reproduced flags plus triage findings. All flag values were verified by static decode and/or live capture on the emulator.*
