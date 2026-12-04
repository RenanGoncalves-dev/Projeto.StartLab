import { useState } from 'react';
import { BocalTab } from './components/BocalTab.js';
import { CentralMeshTab } from './components/CentralMeshTab.js';
import { ConnectionBar } from './components/ConnectionBar.js';
import { HistoryScenesTab } from './components/HistoryScenesTab.js';
import { SaraTab } from './components/SaraTab.js';
import { TomadaTab } from './components/TomadaTab.js';
import { TvBuzzerTab } from './components/TvBuzzerTab.js';
import { SmartLabProvider, type TabKey } from './hooks/useSmartLab.js';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'central', label: 'Central' },
  { key: 'tv', label: 'TV/Buzzer' },
  { key: 'tomada', label: 'Tomada' },
  { key: 'bocal', label: 'Bocal' },
  { key: 'sara', label: 'SARA' },
  { key: 'history', label: 'Histórico' },
];

function SmartLabShell() {
  const [activeTab, setActiveTab] = useState<TabKey>('central');

  return (
    <main className="app">
      <ConnectionBar onOpenSara={() => setActiveTab('sara')} />

      <nav className="tabs" role="tablist" aria-label="Painéis SmartLab">
        {TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              id={`tab-${t.key}`}
              className={`tab-btn ${active ? 'active' : ''}`}
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${t.key}`}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      <div id={`panel-${activeTab}`} role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'central' && <CentralMeshTab />}
        {activeTab === 'tv' && <TvBuzzerTab />}
        {activeTab === 'tomada' && <TomadaTab />}
        {activeTab === 'bocal' && <BocalTab />}
        {activeTab === 'sara' && <SaraTab />}
        {activeTab === 'history' && <HistoryScenesTab />}
      </div>
    </main>
  );
}

export function App() {
  return (
    <SmartLabProvider>
      <SmartLabShell />
    </SmartLabProvider>
  );
}
