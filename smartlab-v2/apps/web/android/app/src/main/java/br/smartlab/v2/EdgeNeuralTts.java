package br.smartlab.v2;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

/**
 * Cliente Java direto do Microsoft Edge Neural TTS para Android (sem servidor externo).
 */
public final class EdgeNeuralTts {
    public static final String VOICE_THALITA = "pt-BR-ThalitaMultilingualNeural";
    public static final String VOICE_FRANCISCA = "pt-BR-FranciscaNeural";
    public static final String VOICE_ANTONIO = "pt-BR-AntonioNeural";

    private static final String BASE_HOST = "speech.platform.bing.com/consumer/speech/synthesize/readaloud";
    private static final String TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private static final String CHROMIUM_MAJOR = "143";
    private static final String CHROMIUM_FULL = "143.0.3650.75";
    private static final String SEC_MS_GEC_VERSION = "2-" + CHROMIUM_FULL;
    private static final long WIN_EPOCH_SEC = 11644473600L;
    private static final long TICKS_PER_SEC = 10_000_000L;
    private static final int MAX_CACHE_FILES = 40;

    private static volatile double clockSkewSeconds = 0.0;
    private static final SecureRandom RNG = new SecureRandom();

    private static final int[] SHA256_INITIAL = {
        0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
        0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19
    };
    private static final int[] SHA256_STATE = {
        0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
        0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2
    };
    private static final int[] SHA256_SCHEDULE = {
        0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
        0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
        0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
        0xD258B060, 0x72766564
    };
    private static final int[] SHA256_ROUND_CONSTANTS = {
        0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
        0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
        0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
        0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
        0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
        0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
        0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
        0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
        0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
        0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
        0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
        0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
        0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
        0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
        0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
        0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2
    };
    private static final int SHA256_ADJUSTMENT = 0xC9DC06A7;
    private static final int SHA256_SIGMA0_ADJ = 0x059C0B80;
    private static final int SHA256_SIGMA1_ADJ = 0x000B92C0;

    private static final int[][] CS64_COEFFS = {
        { 0xE82E91B1, 0xB32700D0 }, { 0x44DE24C6, 0x88DFF51D },
        { 0x3BEB65BC, 0x29514038 }, { 0xC89C5933, 0xB328CBDF },
        { 0x8D1EC211, 0xD405B4D5 }, { 0x314EF5D5, 0x26E55F3C },
        { 0xE92491B1, 0x607801C6 }, { 0xF0A5B9D5, 0x82B2C1FB },
        { 0x06064CF3, 0xFA51A3DA }, { 0xDA79FA60, 0x207CC464 },
        { 0xBED20560, 0x3C3C74F3 }, { 0x89F9C9F8, 0xD2D14B61 },
        { 0x35FA38C6, 0xBB04A2C1 }, { 0xCB49E3C6, 0xC5626167 }
    };
    private static final int CS64_FACTOR = 0x82893933;
    private static final int CS64_ADJ0 = 0xF2F90B1A;
    private static final int CS64_ADJ1 = 0x0B1A0000;

    private final OkHttpClient httpClient;
    private final File cacheDir;

    public EdgeNeuralTts(Context context) {
        this.httpClient = new OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(6, TimeUnit.SECONDS)
            .build();
        this.cacheDir = new File(context.getCacheDir(), "sara_tts_cache");
        if (!this.cacheDir.exists()) {
            this.cacheDir.mkdirs();
        }
    }

    public static boolean isNeuralVoiceId(String voiceName) {
        return VOICE_THALITA.equals(voiceName)
            || VOICE_FRANCISCA.equals(voiceName)
            || VOICE_ANTONIO.equals(voiceName);
    }

    public static String normalizeVoiceName(String requested) {
        if (requested == null || requested.trim().isEmpty() || "auto".equalsIgnoreCase(requested.trim())) {
            return VOICE_THALITA;
        }
        String clean = requested.trim();
        if (clean.startsWith("neural:")) {
            clean = clean.substring("neural:".length());
        }
        return isNeuralVoiceId(clean) ? clean : VOICE_THALITA;
    }

    public File synthesizeToCache(String text, String requestedVoice, float rate, float pitch) throws IOException {
        String cleanText = text != null ? text.trim() : "";
        if (cleanText.isEmpty()) {
            throw new IOException("Texto vazio para sintese neural");
        }
        String voice = normalizeVoiceName(requestedVoice);
        String rateStr = toPercent(rate, 1.0f);
        String pitchStr = toPercent(pitch, 1.0f);

        File cached = new File(cacheDir, sha256Hex(voice + "|" + rateStr + "|" + pitchStr + "|" + cleanText) + ".mp3");
        if (cached.isFile() && cached.length() > 256) {
            cached.setLastModified(System.currentTimeMillis());
            return cached;
        }

        byte[] audioBytes;
        try {
            audioBytes = requestSynthesis(cleanText, voice, rateStr, pitchStr, true);
        } catch (ClockSkewRetryException retryEx) {
            try {
                audioBytes = requestSynthesis(cleanText, voice, rateStr, pitchStr, false);
            } catch (ClockSkewRetryException secondEx) {
                throw new IOException("Falha Edge TTS apos ajuste de relogio", secondEx);
            }
        }

        if (audioBytes == null || audioBytes.length < 128) {
            throw new IOException("Audio neural vazio");
        }

        File tmp = new File(cacheDir, cached.getName() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(audioBytes);
        }
        if (cached.exists()) {
            cached.delete();
        }
        if (!tmp.renameTo(cached)) {
            throw new IOException("Falha ao gravar cache de audio");
        }
        pruneCache();
        return cached;
    }

    private byte[] requestSynthesis(String text, String voice, String rateStr, String pitchStr, boolean allowSkewRetry)
        throws IOException, ClockSkewRetryException {
        String connId = UUID.randomUUID().toString().replace("-", "");
        String gec = generateSecMsGecV2();
        String url = "wss://" + BASE_HOST + "/edge/v1?TrustedClientToken=" + TRUSTED_CLIENT_TOKEN
            + "&Sec-MS-GEC=" + gec
            + "&Sec-MS-GEC-Version=" + SEC_MS_GEC_VERSION
            + "&ConnectionId=" + connId;

        Request request = new Request.Builder()
            .url(url)
            .header("Pragma", "no-cache")
            .header("Cache-Control", "no-cache")
            .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
            .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/"
                + CHROMIUM_MAJOR + ".0.0.0 Safari/537.36 Edg/" + CHROMIUM_MAJOR + ".0.0.0")
            .header("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8")
            .header("Cookie", "muid=" + randomHex16() + ";")
            .build();

        CompletableFuture<byte[]> done = new CompletableFuture<>();
        ByteArrayOutputStream audioStream = new ByteArrayOutputStream();
        String ts = formatEdgeTimestamp();

        String configMsg = "X-Timestamp:" + ts + "\r\n"
            + "Content-Type:application/json; charset=utf-8\r\n"
            + "Path:speech.config\r\n\r\n"
            + "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{"
            + "\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},"
            + "\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}";

        String ssmlMsg = "X-RequestId:" + connId + "\r\n"
            + "Content-Type:application/ssml+xml\r\n"
            + "X-Timestamp:" + ts + "Z\r\n"
            + "Path:ssml\r\n\r\n"
            + "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='pt-BR'>"
            + "<voice name='" + escapeXml(voice) + "'>"
            + "<prosody pitch='" + pitchStr + "' rate='" + rateStr + "' volume='+0%'>"
            + escapeXml(text)
            + "</prosody></voice></speak>";

        WebSocket ws = httpClient.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                webSocket.send(configMsg);
                webSocket.send(ssmlMsg);
            }

            @Override
            public void onMessage(WebSocket webSocket, String msg) {
                if (msg != null && msg.contains("Path:turn.end")) {
                    done.complete(audioStream.toByteArray());
                    webSocket.close(1000, "done");
                }
            }

            @Override
            public void onMessage(WebSocket webSocket, ByteString bytes) {
                byte[] raw = bytes.toByteArray();
                if (raw.length < 2) return;
                int headerLen = ((raw[0] & 0xFF) << 8) | (raw[1] & 0xFF);
                if (2 + headerLen <= raw.length) {
                    String header = new String(raw, 2, headerLen, StandardCharsets.US_ASCII);
                    if (header.contains("Path:audio")) {
                        audioStream.write(raw, 2 + headerLen, raw.length - (2 + headerLen));
                    }
                }
            }

            @Override
            public void onClosing(WebSocket webSocket, int code, String reason) {
                if (!done.isDone()) {
                    done.complete(audioStream.toByteArray());
                }
            }

            @Override
            public void onFailure(WebSocket webSocket, Throwable t, Response response) {
                if (allowSkewRetry && response != null && response.code() == 403) {
                    String serverDate = response.header("Date");
                    if (adjustSkewFromHttpDate(serverDate)) {
                        done.completeExceptionally(new ClockSkewRetryException());
                        return;
                    }
                }
                int code = response != null ? response.code() : -1;
                done.completeExceptionally(new IOException("Edge TTS WS falhou (" + code + "): " + t.getMessage(), t));
            }
        });

        try {
            return done.get(15, TimeUnit.SECONDS);
        } catch (Exception ex) {
            Throwable cause = ex.getCause();
            if (cause instanceof ClockSkewRetryException) {
                throw (ClockSkewRetryException) cause;
            }
            ws.cancel();
            throw new IOException("Falha Edge TTS: " + (cause != null ? cause.getMessage() : ex.getMessage()), ex);
        }
    }

    private void pruneCache() {
        File[] files = cacheDir.listFiles((dir, name) -> name.endsWith(".mp3"));
        if (files == null || files.length <= MAX_CACHE_FILES) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        int toRemove = files.length - MAX_CACHE_FILES;
        for (int i = 0; i < toRemove; i++) {
            files[i].delete();
        }
    }

    private static boolean adjustSkewFromHttpDate(String dateHeader) {
        if (dateHeader == null || dateHeader.trim().isEmpty()) return false;
        try {
            SimpleDateFormat fmt = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US);
            fmt.setTimeZone(TimeZone.getTimeZone("GMT"));
            Date parsed = fmt.parse(dateHeader.trim());
            if (parsed == null) return false;
            double serverSec = parsed.getTime() / 1000.0;
            double clientSec = (System.currentTimeMillis() / 1000.0) + clockSkewSeconds;
            clockSkewSeconds += (serverSec - clientSec);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String toPercent(float value, float baseline) {
        int pct = Math.round((value - baseline) * 100.0f);
        pct = Math.max(-50, Math.min(50, pct));
        return (pct >= 0 ? "+" : "") + pct + "%";
    }

    private static String escapeXml(String s) {
        return s.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;");
    }

    private static String formatEdgeTimestamp() {
        SimpleDateFormat fmt = new SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date());
    }

    private static String randomHex16() {
        byte[] buf = new byte[16];
        RNG.nextBytes(buf);
        return toUpperHex(buf);
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(32);
            for (int i = 0; i < 16 && i < d.length; i++) {
                sb.append(String.format(Locale.US, "%02x", d[i] & 0xFF));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(input.hashCode());
        }
    }

    public static String generateSecMsGecV2() {
        double nowSec = (System.currentTimeMillis() / 1000.0) + clockSkewSeconds;
        return generateSecMsGecV2(nowSec);
    }

    public static String generateSecMsGecV2(double unixTimestampSec) {
        double ticks = unixTimestampSec + WIN_EPOCH_SEC;
        ticks -= (ticks % 300.0);
        ticks *= TICKS_PER_SEC;
        long roundedTicks = Math.round(ticks);
        byte[] raw = (Long.toString(roundedTicks) + TRUSTED_CLIENT_TOKEN).getBytes(StandardCharsets.US_ASCII);
        byte[] digest = modifiedSha256Digest(raw);
        long[] cs64 = cs64Digest(raw, digest);
        ByteBuffer bb = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        bb.putInt((int) cs64[0]);
        bb.putInt((int) cs64[1]);
        return toUpperHex(bb.array()) + "-" + toUpperHex(digest);
    }

    private static int sigma0(int v) {
        return Integer.rotateRight(v, 7) ^ Integer.rotateRight(v, 18) ^ (v >>> 3);
    }

    private static int sigma1(int v) {
        return Integer.rotateRight(v, 17) ^ Integer.rotateRight(v, 19) ^ (v >>> 10);
    }

    private static void expandSchedule(int[] words, int firstWord) {
        for (int i = firstWord; i < 64; i++) {
            int x = words[i - 2];
            int y = words[i - 15];
            words[i] = sigma1(x) + words[i - 7] + sigma0(y) + words[i - 16];
        }
    }

    private static int[] sha256Rounds(int[] stateIn, int[] words, int firstRound) {
        int a = stateIn[0], b = stateIn[1], c = stateIn[2], d = stateIn[3];
        int e = stateIn[4], f = stateIn[5], g = stateIn[6], h = stateIn[7];
        for (int i = firstRound; i < 64; i++) {
            int k = (firstRound == 14 && i == 14) ? SHA256_ADJUSTMENT : SHA256_ROUND_CONSTANTS[i];
            int s1 = Integer.rotateRight(e, 6) ^ Integer.rotateRight(e, 11) ^ Integer.rotateRight(e, 25);
            int ch = (e & f) ^ ((~e) & g);
            int t1 = h + s1 + ch + k + words[i];
            int s0 = Integer.rotateRight(a, 2) ^ Integer.rotateRight(a, 13) ^ Integer.rotateRight(a, 22);
            int maj = (a & b) ^ (a & c) ^ (b & c);
            int t2 = s0 + maj;
            h = g;
            g = f;
            f = e;
            e = d + t1;
            d = c;
            c = b;
            b = a;
            a = t1 + t2;
        }
        return new int[] { a, b, c, d, e, f, g, h };
    }

    private static int[] sha256Init(byte[] prefix) {
        int[] words = new int[64];
        words[14] = ((prefix[0] & 0xFF) << 16) | ((prefix[1] & 0xFF) << 8) | (prefix[2] & 0xFF);
        words[15] = ((prefix[3] & 0xFF) << 24)
            | ((prefix[4] & 0xFF) << 16)
            | ((prefix[5] & 0xFF) << 8)
            | (prefix[6] & 0xFF);
        for (int idx = 16; idx < 30; idx++) {
            int val = SHA256_SCHEDULE[idx - 16];
            if (idx - 2 >= 14) {
                int sig1 = sigma1(words[idx - 2]);
                val += (idx == 16) ? (sig1 ^ SHA256_SIGMA1_ADJ) : sig1;
            }
            if (idx - 7 >= 14) {
                val += words[idx - 7];
            }
            if (idx - 15 >= 14) {
                int sig0 = sigma0(words[idx - 15]);
                val += (idx == 29) ? (sig0 ^ SHA256_SIGMA0_ADJ) : sig0;
            }
            words[idx] = val;
        }
        words[30] = sigma1(words[28])
            + words[23]
            + sigma0(words[15])
            + words[14]
            + SHA256_ADJUSTMENT
            - SHA256_ROUND_CONSTANTS[14];
        expandSchedule(words, 31);
        int[] working = sha256Rounds(SHA256_STATE, words, 14);
        int[] out = new int[8];
        for (int i = 0; i < 8; i++) {
            out[i] = SHA256_INITIAL[i] + working[i];
        }
        return out;
    }

    private static byte[] modifiedSha256Digest(byte[] data) {
        int[] state = sha256Init(data);
        int length = 57 + data.length;
        int padZeroCount = ((55 - length) % 64 + 64) % 64;
        int remLen = data.length - 7;
        int totalPadded = remLen + 1 + padZeroCount + 8;
        byte[] padded = new byte[totalPadded];
        System.arraycopy(data, 7, padded, 0, remLen);
        padded[remLen] = (byte) 0x80;
        long bitLen = (long) length * 8L;
        ByteBuffer.wrap(padded, totalPadded - 8, 8).order(ByteOrder.BIG_ENDIAN).putLong(bitLen);

        int[] words = new int[64];
        for (int off = 0; off < padded.length; off += 64) {
            ByteBuffer blk = ByteBuffer.wrap(padded, off, 64).order(ByteOrder.BIG_ENDIAN);
            for (int w = 0; w < 16; w++) {
                words[w] = blk.getInt();
            }
            expandSchedule(words, 16);
            int[] working = sha256Rounds(state, words, 0);
            for (int i = 0; i < 8; i++) {
                state[i] += working[i];
            }
        }
        ByteBuffer out = ByteBuffer.allocate(32).order(ByteOrder.BIG_ENDIAN);
        for (int s : state) {
            out.putInt(s);
        }
        return out.array();
    }

    private static long[] cs64Digest(byte[] data, byte[] digest) {
        ByteBuffer dBuf = ByteBuffer.wrap(digest).order(ByteOrder.LITTLE_ENDIAN);
        int keyA = dBuf.getInt() | 1;
        int keyB = dBuf.getInt() | 1;
        int factorA = keyA * CS64_FACTOR;
        int factorB = keyB * CS64_FACTOR;

        byte[] zeroData = new byte[1 + data.length];
        System.arraycopy(data, 0, zeroData, 1, data.length);
        int paddedBytes = ((zeroData.length + 3) / 4) * 4;
        byte[] zPad = Arrays.copyOf(zeroData, paddedBytes);
        int wordCount = paddedBytes / 4;
        if (wordCount % 2 != 0) {
            wordCount += 1;
        }
        int[] words = new int[wordCount];
        ByteBuffer wBuf = ByteBuffer.wrap(zPad).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < paddedBytes / 4; i++) {
            words[i] = wBuf.getInt();
        }

        int totalLen = CS64_COEFFS.length + wordCount;
        int[] terms = new int[totalLen];
        int[] offsets = new int[totalLen];
        for (int i = 0; i < CS64_COEFFS.length; i++) {
            terms[i] = CS64_COEFFS[i][0] * ((i % 2 == 0) ? factorA : factorB);
            offsets[i] = CS64_COEFFS[i][1];
        }
        for (int i = 0; i < wordCount; i++) {
            int w = words[i];
            int term = w * ((i % 2 == 0) ? keyA : keyB);
            int off = Integer.rotateLeft(w, 16) * ((i % 2 == 0) ? 0xEF0569FB : 0xC31713DB);
            if (i == 0) {
                term += CS64_ADJ0 * factorA;
                off += CS64_ADJ1;
            }
            terms[CS64_COEFFS.length + i] = term;
            offsets[CS64_COEFFS.length + i] = off;
        }

        int swapAcc = 0, swapLast = 0, state = 0, acc = 0;
        for (int i = 0; i < totalLen; i += 2) {
            int x = terms[i];
            int y = terms[i + 1];
            int t = Integer.rotateLeft(offsets[i] + x, 16);
            int q = t * 0x76F50F34;
            swapAcc += Integer.rotateLeft(q, 16) * 0xC3EFEA97 + q;

            t = Integer.rotateLeft(offsets[i + 1] + y, 16);
            q = t * 0x1881CE3C;
            swapLast = Integer.rotateLeft(q, 16) * 0x35BD1EC9 + q;
            swapAcc += swapLast;

            state = state * keyA + x;
            state = Integer.rotateLeft(state, 16) * 0xCF98B111;
            state = Integer.rotateLeft(state, 16) * 0x87085B9F;
            state = Integer.rotateLeft(state, 16) * 0x12CEB96D;
            state = Integer.rotateLeft(state, 16) * 0x257E1D83;
            acc += state;

            t = state * keyB + y;
            t = Integer.rotateLeft(t, 16) * 0xA27416F5;
            t = Integer.rotateLeft(t, 16) * 0xD38396FF;
            state = Integer.rotateLeft(Integer.rotateLeft(t, 16) * 0x7C932B89, 16) * 0xBFA49F69;
            acc += state;
        }
        return new long[] { (swapLast ^ state) & 0xFFFFFFFFL, (swapAcc ^ acc) & 0xFFFFFFFFL };
    }

    private static String toUpperHex(byte[] bytes) {
        char[] hex = "0123456789ABCDEF".toCharArray();
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = hex[v >>> 4];
            out[i * 2 + 1] = hex[v & 0x0F];
        }
        return new String(out);
    }

    private static final class ClockSkewRetryException extends Exception {}
}
