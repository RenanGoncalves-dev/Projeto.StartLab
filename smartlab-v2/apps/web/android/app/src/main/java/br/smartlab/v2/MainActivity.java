package br.smartlab.v2;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaraVoicePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
