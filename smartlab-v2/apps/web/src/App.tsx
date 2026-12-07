import { useState } from 'react';
import { BocalTab } from './components/BocalTab.js';
import { CentralMeshTab } from './components/CentralMeshTab.js';
import { ConnectionBar } from './components/ConnectionBar.js';
import { HistoryScenesTab } from './components/HistoryScenesTab.js';
import {
  IconBulb,
  IconHistory,
  IconHub,
  IconMic,
  IconPrinter,
  IconTv,
} from './components/Icons.js';
import { SaraTab } from './components/SaraTab.js';
import { TomadaTab } from './components/TomadaTab.js';
import { TvBuzzerTab } from './components/TvBuzzerTab.js';
import { SmartLabProvider, type TabKey } from './hooks/useSmartLab.js';

const TABS: Array<{ key: TabKey; label: string; Icon: typeof IconHub }> = [
  { key: 'central', label: 'Início', Icon: IconHub },
  { key: 'tv', label: 'TV & Som', Icon: IconTv },
  { key: 'tomada', label: '3D Print', Icon: IconPrinter },
  { key: 'bocal', label: 'Luz', Icon: IconBulb },
  { key: 'sara', label: 'SARA', Icon: IconMic },
  { key: 'history', label: 'Logs', Icon: IconHistory },
];

function SmartLabShell() {
  const [activeTab, setActiveTab] = useState<TabKey>('central');

  return (
    <div className="shell">
      <main className="app">
        <ConnectionBar onOpenSara={() => setActiveTab('sara')} activeTab={activeTab} />

        <div
          id={`panel-${activeTab}`}
          className="tab-stage"
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === 'central' && <CentralMeshTab onNavigate={setActiveTab} />}
          {activeTab === 'tv' && <TvBuzzerTab />}
          {activeTab === 'tomada' && <TomadaTab />}
          {activeTab === 'bocal' && <BocalTab />}
          {activeTab === 'sara' && <SaraTab />}
          {activeTab === 'history' && <HistoryScenesTab />}
        </div>
      </main>

      <nav className="bottom-dock" role="tablist" aria-label="Navegação SmartLab">
        <div className="bottom-dock-inner">
          {TABS.map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                id={`tab-${key}`}
                className={`dock-item ${active ? 'active' : ''} ${key === 'sara' ? 'dock-sara' : ''}`}
                role="tab"
                aria-selected={active}
                aria-controls={`panel-${key}`}
                onClick={() => setActiveTab(key)}
              >
                <span className="dock-icon">
                  <Icon width={20} height={20} />
                </span>
                <span className="dock-label">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export function App() {
  return (
    <SmartLabProvider>
      <SmartLabShell />
    </SmartLabProvider>
  );
}
