<?php

use App\Http\Controllers\SmartLabController;
use Illuminate\Support\Facades\Route;

Route::get('/', [SmartLabController::class, 'index'])->name('smartlab.index');
Route::get('/api/ecosystem', [SmartLabController::class, 'ecosystem'])->name('smartlab.ecosystem');
