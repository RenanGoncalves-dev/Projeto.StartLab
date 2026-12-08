package br.smartlab.v2;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(
    name = "SaraVoice",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO },
            alias = "microphone"
        )
    }
)
public class SaraVoicePlugin extends Plugin {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SpeechRecognizer speechRecognizer;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private boolean ttsInitializing = false;
    private final List<Runnable> ttsReadyCallbacks = new ArrayList<>();

    private String preferredVoiceName = "auto";
    private float ttsPitch = 1.12f;
    private float ttsRate = 1.06f;
    private String activeVoiceName = "";

    private PluginCall pendingSpeakCall;
    private String pendingSpeakText;
    private String pendingUtteranceId;
    private Runnable speakTimeoutRunnable;

    private EdgeNeuralTts neuralTts;
    private final ExecutorService neuralExecutor = Executors.newSingleThreadExecutor();
    private final AtomicInteger speakGeneration = new AtomicInteger(0);
    private MediaPlayer neuralPlayer;

    @Override
    public void load() {
        super.load();
        neuralTts = new EdgeNeuralTts(getContext().getApplicationContext());
    }

    @SuppressWarnings("deprecation")
    private boolean isLegacyNetworkConnected(ConnectivityManager cm) {
        NetworkInfo info = cm.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    private boolean isOnline() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null) return false;
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        }
        return isLegacyNetworkConnected(cm);
    }

    @PluginMethod
    public void checkInternet(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("online", isOnline());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMicPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("microphone", call, "micPermissionCallback");
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (!isOnline()) {
            call.reject("Sem internet. A SARA precisa de internet para reconhecimento de voz.");
            return;
        }
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "startListeningAfterPermission");
            return;
        }
        launchRecognizer(call);
    }

    @PermissionCallback
    private void startListeningAfterPermission(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Permissão de microfone negada.");
            return;
        }
        if (!isOnline()) {
            call.reject("Sem internet. A SARA precisa de internet para reconhecimento de voz.");
            return;
        }
        launchRecognizer(call);
    }

    private void emitState(String state) {
        JSObject data = new JSObject();
        data.put("state", state);
        notifyListeners("saraState", data);
    }

    private void destroyRecognizerOnMain() {
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception ignored) {}
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private String mapSpeechError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "network";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "no_match";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "speech_timeout";
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "permission";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "busy";
            case SpeechRecognizer.ERROR_CLIENT:
                return "client";
            default:
                return "unknown";
        }
    }

    private void launchRecognizer(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("Serviço de reconhecimento de voz do Android indisponível neste aparelho.");
            return;
        }

        mainHandler.post(() -> {
            destroyRecognizerOnMain();

            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    emitState("listening");
                }

                @Override
                public void onBeginningOfSpeech() {}

                @Override
                public void onRmsChanged(float rmsdB) {}

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {}

                @Override
                public void onError(int error) {
                    destroyRecognizerOnMain();
                    emitState("idle");
                    JSObject err = new JSObject();
                    err.put("code", mapSpeechError(error));
                    err.put("rawCode", error);
                    notifyListeners("saraError", err);
                }

                @Override
                public void onResults(Bundle results) {
                    ArrayList<String> matches = results != null
                        ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    destroyRecognizerOnMain();
                    emitState("idle");

                    String best = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                    JSArray arr = new JSArray();
                    if (matches != null) {
                        for (String m : matches) {
                            arr.put(m);
                        }
                    }
                    JSObject payload = new JSObject();
                    payload.put("text", best);
                    payload.put("matches", arr);
                    notifyListeners("saraResult", payload);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> matches = partialResults != null
                        ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    if (matches != null && !matches.isEmpty()) {
                        JSObject payload = new JSObject();
                        payload.put("text", matches.get(0));
                        notifyListeners("saraPartial", payload);
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pt-BR");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "pt-BR");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

            try {
                speechRecognizer.startListening(intent);
                call.resolve();
            } catch (Exception ex) {
                destroyRecognizerOnMain();
                emitState("idle");
                call.reject("Falha ao iniciar microfone: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        mainHandler.post(() -> {
            destroyRecognizerOnMain();
            emitState("idle");
            call.resolve();
        });
    }

    private void finishSpeakCall(String expectedId) {
        mainHandler.post(() -> {
            if (expectedId != null && !expectedId.equals(pendingUtteranceId)) {
                return;
            }
            if (speakTimeoutRunnable != null) {
                mainHandler.removeCallbacks(speakTimeoutRunnable);
                speakTimeoutRunnable = null;
            }
            PluginCall call = pendingSpeakCall;
            pendingSpeakCall = null;
            pendingUtteranceId = null;
            pendingSpeakText = null;
            if (call != null) {
                call.resolve();
            }
        });
    }

    private float clampFloat(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    private int scoreVoice(Voice voice, String defaultVoiceName, boolean online) {
        if (voice == null || voice.getLocale() == null) return Integer.MIN_VALUE;
        if (!"pt".equalsIgnoreCase(voice.getLocale().getLanguage())) return Integer.MIN_VALUE;

        Set<String> features = voice.getFeatures();
        if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
            return Integer.MIN_VALUE;
        }
        if (voice.isNetworkConnectionRequired() && !online) {
            return Integer.MIN_VALUE;
        }

        int score = 0;
        if ("BR".equalsIgnoreCase(voice.getLocale().getCountry())) {
            score += 60;
        }
        int quality = voice.getQuality();
        if (quality >= Voice.QUALITY_VERY_HIGH) {
            score += 25;
        } else if (quality >= Voice.QUALITY_HIGH) {
            score += 15;
        }

        String name = voice.getName() != null ? voice.getName().toLowerCase(Locale.ROOT) : "";
        if (name.contains("pte") || name.contains("ptf")) {
            score += 35;
        } else if (name.contains("ptg") || name.contains("ptd")) {
            score += 25;
        }
        if (!name.contains("google") && (name.contains("smt") || name.contains("samsung"))) {
            score += 30;
        }
        if (voice.isNetworkConnectionRequired()) {
            score += 15;
        }
        if (defaultVoiceName != null && defaultVoiceName.equals(voice.getName())) {
            score -= 40;
        }
        if (name.contains("afs-local")) {
            score -= 35;
        } else if (name.contains("afs")) {
            score -= 15;
        }
        return score;
    }

    private void selectBestPtBrVoice(String requestedName) {
        if (tts == null) return;
        Set<Voice> allVoices;
        try {
            allVoices = tts.getVoices();
        } catch (Exception ignored) {
            allVoices = null;
        }

        if (allVoices == null || allVoices.isEmpty()) {
            int langRes = tts.setLanguage(Locale.forLanguageTag("pt-BR"));
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.getDefault());
            }
            activeVoiceName = "";
            return;
        }

        String wanted = requestedName != null ? requestedName.trim() : "";
        if (!wanted.isEmpty() && !"auto".equalsIgnoreCase(wanted)) {
            for (Voice v : allVoices) {
                if (wanted.equals(v.getName())) {
                    tts.setVoice(v);
                    activeVoiceName = v.getName();
                    return;
                }
            }
        }

        Voice defaultVoice = null;
        try {
            defaultVoice = tts.getDefaultVoice();
        } catch (Exception ignored) {}
        String defaultVoiceName = defaultVoice != null ? defaultVoice.getName() : "";
        boolean online = isOnline();

        Voice bestVoice = null;
        int bestScore = Integer.MIN_VALUE;
        for (Voice v : allVoices) {
            int score = scoreVoice(v, defaultVoiceName, online);
            if (score > bestScore) {
                bestScore = score;
                bestVoice = v;
            }
        }

        if (bestVoice != null) {
            tts.setVoice(bestVoice);
            activeVoiceName = bestVoice.getName();
        } else {
            tts.setLanguage(Locale.forLanguageTag("pt-BR"));
            activeVoiceName = "";
        }
    }

    private void flushTtsCallbacks() {
        List<Runnable> callbacks = new ArrayList<>(ttsReadyCallbacks);
        ttsReadyCallbacks.clear();
        for (Runnable cb : callbacks) {
            cb.run();
        }
    }

    private void ensureTtsInitialized(Runnable onReady) {
        if (ttsReady && tts != null) {
            if (onReady != null) onReady.run();
            return;
        }
        if (onReady != null) {
            ttsReadyCallbacks.add(onReady);
        }
        if (ttsInitializing) {
            return;
        }

        ttsInitializing = true;
        tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
            mainHandler.post(() -> {
                ttsInitializing = false;
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int langRes = tts.setLanguage(Locale.forLanguageTag("pt-BR"));
                    if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(Locale.getDefault());
                    }
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {}

                        @Override
                        public void onDone(String utteranceId) {
                            finishSpeakCall(utteranceId);
                        }

                        @Override
                        @SuppressWarnings("deprecation")
                        public void onError(String utteranceId) {
                            finishSpeakCall(utteranceId);
                        }

                        @Override
                        public void onError(String utteranceId, int errorCode) {
                            finishSpeakCall(utteranceId);
                        }
                    });
                    ttsReady = true;
                    selectBestPtBrVoice(preferredVoiceName);
                } else {
                    ttsReady = false;
                }
                flushTtsCallbacks();
            });
        });
    }

    private void triggerTtsSpeak(String text) {
        if (tts == null || !ttsReady) {
            finishSpeakCall(null);
            return;
        }
        ttsPitch = clampFloat(ttsPitch, 0.6f, 1.6f);
        ttsRate = clampFloat(ttsRate, 0.6f, 1.6f);
        selectBestPtBrVoice(preferredVoiceName);
        tts.setPitch(ttsPitch);
        tts.setSpeechRate(ttsRate);

        String utteranceId = UUID.randomUUID().toString();
        pendingUtteranceId = utteranceId;

        if (speakTimeoutRunnable != null) {
            mainHandler.removeCallbacks(speakTimeoutRunnable);
        }
        long timeoutMs = Math.max(4000L, text.length() * 140L);
        speakTimeoutRunnable = () -> finishSpeakCall(utteranceId);
        mainHandler.postDelayed(speakTimeoutRunnable, timeoutMs);

        int rc = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
        if (rc != TextToSpeech.SUCCESS) {
            finishSpeakCall(utteranceId);
        }
    }

    @PluginMethod
    public void listVoices(PluginCall call) {
        mainHandler.post(() -> ensureTtsInitialized(() -> {
            JSArray arr = new JSArray();
            String[][] neuralOptions = {
                { "neural:" + EdgeNeuralTts.VOICE_THALITA, "pt-BR", "Thalita Neural (Dinâmica)" },
                { "neural:" + EdgeNeuralTts.VOICE_FRANCISCA, "pt-BR", "Francisca Neural (Suave)" },
                { "neural:" + EdgeNeuralTts.VOICE_ANTONIO, "pt-BR", "Antônio Neural (Grave)" },
            };
            for (String[] nv : neuralOptions) {
                JSObject nItem = new JSObject();
                nItem.put("name", nv[0]);
                nItem.put("locale", nv[1]);
                nItem.put("quality", Voice.QUALITY_VERY_HIGH);
                nItem.put("network", true);
                nItem.put("neural", true);
                nItem.put("isDefault", false);
                arr.put(nItem);
            }
            if (ttsReady && tts != null) {
                Set<Voice> allVoices = null;
                try {
                    allVoices = tts.getVoices();
                } catch (Exception ignored) {}
                Voice defaultVoice = null;
                try {
                    defaultVoice = tts.getDefaultVoice();
                } catch (Exception ignored) {}
                String defaultVoiceName = defaultVoice != null ? defaultVoice.getName() : "";
                boolean online = isOnline();

                if (allVoices != null) {
                    List<Voice> ptVoices = new ArrayList<>();
                    for (Voice v : allVoices) {
                        if (scoreVoice(v, defaultVoiceName, online) > Integer.MIN_VALUE) {
                            ptVoices.add(v);
                        }
                    }
                    Collections.sort(ptVoices, Comparator.comparingInt(
                        (Voice v) -> scoreVoice(v, defaultVoiceName, online)
                    ).reversed());

                    for (Voice v : ptVoices) {
                        JSObject item = new JSObject();
                        item.put("name", v.getName());
                        item.put("locale", v.getLocale().toLanguageTag());
                        item.put("quality", v.getQuality());
                        item.put("network", v.isNetworkConnectionRequired());
                        item.put("isDefault", defaultVoiceName.equals(v.getName()));
                        arr.put(item);
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("voices", arr);
            ret.put("activeVoice", activeVoiceName);
            call.resolve(ret);
        }));
    }

    @PluginMethod
    public void setVoiceConfig(PluginCall call) {
        String voiceName = call.getString("voiceName", null);
        Double pitch = call.getDouble("pitch", null);
        Double rate = call.getDouble("rate", null);

        mainHandler.post(() -> {
            if (voiceName != null && !voiceName.trim().isEmpty()) {
                preferredVoiceName = voiceName.trim();
            }
            if (pitch != null) {
                ttsPitch = clampFloat(pitch.floatValue(), 0.6f, 1.6f);
            }
            if (rate != null) {
                ttsRate = clampFloat(rate.floatValue(), 0.6f, 1.6f);
            }
            if (ttsReady && tts != null) {
                selectBestPtBrVoice(preferredVoiceName);
                tts.setPitch(ttsPitch);
                tts.setSpeechRate(ttsRate);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("activeVoice", activeVoiceName);
            call.resolve(ret);
        });
    }

    private void releaseNeuralPlayer() {
        if (neuralPlayer != null) {
            try {
                if (neuralPlayer.isPlaying()) {
                    neuralPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                neuralPlayer.release();
            } catch (Exception ignored) {}
            neuralPlayer = null;
        }
    }

    private boolean wantsNeuralVoice(String voiceName) {
        if (!isOnline() || neuralTts == null) return false;
        if (voiceName == null || voiceName.trim().isEmpty()) return true;
        String clean = voiceName.trim();
        return "auto".equalsIgnoreCase(clean) || clean.startsWith("neural:") || EdgeNeuralTts.isNeuralVoiceId(clean);
    }

    private void speakWithNativeFallback(String cleanText, int gen) {
        mainHandler.post(() -> {
            if (gen != speakGeneration.get()) return;
            pendingSpeakText = cleanText;
            ensureTtsInitialized(() -> {
                if (gen != speakGeneration.get()) return;
                if (!ttsReady || tts == null) {
                    finishSpeakCall(null);
                    return;
                }
                if (pendingSpeakText != null) {
                    triggerTtsSpeak(pendingSpeakText);
                }
            });
        });
    }

    private void playNeuralAudioFile(File mp3File, String cleanText, int gen) {
        mainHandler.post(() -> {
            if (gen != speakGeneration.get()) return;
            releaseNeuralPlayer();
            try {
                MediaPlayer mp = new MediaPlayer();
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                mp.setDataSource(mp3File.getAbsolutePath());
                mp.setOnCompletionListener(player -> {
                    releaseNeuralPlayer();
                    if (gen == speakGeneration.get()) {
                        finishSpeakCall(null);
                    }
                });
                mp.setOnErrorListener((player, what, extra) -> {
                    releaseNeuralPlayer();
                    speakWithNativeFallback(cleanText, gen);
                    return true;
                });
                mp.prepare();
                neuralPlayer = mp;
                activeVoiceName = EdgeNeuralTts.normalizeVoiceName(preferredVoiceName);
                mp.start();
            } catch (Exception ex) {
                releaseNeuralPlayer();
                speakWithNativeFallback(cleanText, gen);
            }
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        String cleanText = text.trim();
        String voiceName = call.getString("voiceName", null);
        Double pitch = call.getDouble("pitch", null);
        Double rate = call.getDouble("rate", null);

        mainHandler.post(() -> {
            if (voiceName != null && !voiceName.trim().isEmpty()) {
                preferredVoiceName = voiceName.trim();
            }
            if (pitch != null) {
                ttsPitch = clampFloat(pitch.floatValue(), 0.6f, 1.6f);
            }
            if (rate != null) {
                ttsRate = clampFloat(rate.floatValue(), 0.6f, 1.6f);
            }

            final int gen = speakGeneration.incrementAndGet();
            releaseNeuralPlayer();
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Exception ignored) {}
            }
            if (pendingSpeakCall != null) {
                pendingSpeakCall.resolve();
                pendingSpeakCall = null;
            }
            pendingSpeakCall = call;

            if (wantsNeuralVoice(preferredVoiceName)) {
                final String targetVoice = preferredVoiceName;
                final float reqRate = ttsRate;
                final float reqPitch = ttsPitch;
                neuralExecutor.execute(() -> {
                    if (gen != speakGeneration.get()) return;
                    try {
                        File mp3 = neuralTts.synthesizeToCache(cleanText, targetVoice, reqRate, reqPitch);
                        playNeuralAudioFile(mp3, cleanText, gen);
                    } catch (Exception err) {
                        speakWithNativeFallback(cleanText, gen);
                    }
                });
                return;
            }

            speakWithNativeFallback(cleanText, gen);
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        mainHandler.post(() -> {
            speakGeneration.incrementAndGet();
            releaseNeuralPlayer();
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Exception ignored) {}
            }
            finishSpeakCall(null);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        neuralExecutor.shutdownNow();
        mainHandler.post(() -> {
            speakGeneration.incrementAndGet();
            releaseNeuralPlayer();
            destroyRecognizerOnMain();
            if (speakTimeoutRunnable != null) {
                mainHandler.removeCallbacks(speakTimeoutRunnable);
                speakTimeoutRunnable = null;
            }
            if (tts != null) {
                try {
                    tts.stop();
                    tts.shutdown();
                } catch (Exception ignored) {}
                tts = null;
                ttsReady = false;
            }
        });
        super.handleOnDestroy();
    }
}
