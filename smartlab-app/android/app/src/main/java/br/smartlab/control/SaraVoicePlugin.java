package br.smartlab.control;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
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
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;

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

    private PluginCall pendingSpeakCall;
    private String pendingSpeakText;
    private String pendingUtteranceId;
    private Runnable speakTimeoutRunnable;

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

    private void triggerTtsSpeak(String text) {
        if (tts == null || !ttsReady) {
            finishSpeakCall(null);
            return;
        }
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
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }

        mainHandler.post(() -> {
            if (pendingSpeakCall != null) {
                pendingSpeakCall.resolve();
                pendingSpeakCall = null;
            }
            pendingSpeakCall = call;
            pendingSpeakText = text.trim();

            if (ttsReady && tts != null) {
                triggerTtsSpeak(pendingSpeakText);
                return;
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
                        tts.setSpeechRate(1.02f);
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
                        if (pendingSpeakText != null) {
                            triggerTtsSpeak(pendingSpeakText);
                        }
                    } else {
                        ttsReady = false;
                        finishSpeakCall(null);
                    }
                });
            });
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        mainHandler.post(() -> {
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
        mainHandler.post(() -> {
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
