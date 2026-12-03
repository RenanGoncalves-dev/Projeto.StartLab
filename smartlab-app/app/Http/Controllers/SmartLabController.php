<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\View\View;

class SmartLabController extends Controller
{
    public function index(): View
    {
        return view('smartlab', [
            'ecosystem' => $this->ecosystemData(),
        ]);
    }

    public function ecosystem(): JsonResponse
    {
        return response()->json($this->ecosystemData());
    }

    private function ecosystemData(): array
    {
        return [
            'ble' => [
                'serviceUuid' => '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
                'rxCharUuid' => 'beb5483e-36e1-4688-b7f5-ea07361b26a8',
                'txCharUuid' => '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
            ],
            'nodes' => [
                'tv' => [
                    'name' => 'SmartLab-TV',
                    'role' => 'tv_buzzer',
                    'defaultHost' => 'http://philips-tv.local',
                ],
                'tomada' => [
                    'name' => 'SmartLab-Tomada',
                    'role' => 'tomada_3d',
                    'defaultHost' => 'http://tomada.local',
                ],
                'bocal' => [
                    'name' => 'SmartLab-Bocal',
                    'role' => 'bocal',
                    'defaultHost' => 'http://bocal.local',
                ],
            ],
            'presets' => [
                ['label' => 'Teste bancada (10s / 5s / 5s / 10s)', 'values' => [10, 5, 5, 10]],
                ['label' => 'PLA - Bambu Lab (1h / 5m / 2m / 5m)', 'values' => [3600, 300, 120, 300]],
                ['label' => 'PETG - Bambu Lab (1h30 / 5m / 2m / 8m)', 'values' => [5400, 300, 120, 480]],
                ['label' => 'ABS/ASA - Bambu Lab (2h / 10m / 3m / 15m)', 'values' => [7200, 600, 180, 900]],
            ],
        ];
    }
}
