package br.smartlab.v2;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class EdgeNeuralTtsTest {
    @Test
    public void matchesPythonReferenceSecMsGecV2Vectors() {
        assertEquals(
            "2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2",
            EdgeNeuralTts.generateSecMsGecV2(1700000000L)
        );
        assertEquals(
            "B538F7BBB3CD8361-E46801D7149FAB338E06D8EE425515989069F4E177D2D6E7B0E7B586BD9F1D86",
            EdgeNeuralTts.generateSecMsGecV2(1765000000L)
        );
    }
}
