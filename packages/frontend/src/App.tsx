/**
 * Root application component.
 * Uses simple state-based navigation (no React Router).
 * Requirements: 5.1
 */
import { AppProvider, useAppContext } from './context/AppContext';
import { BonsaiOverview } from './components/BonsaiOverview';
import { BonsaiDetail } from './components/BonsaiDetail';

function AppRouter() {
  const { selectedBonsaiId, setSelectedBonsaiId } = useAppContext();

  if (selectedBonsaiId) {
    return (
      <BonsaiDetail
        bonsaiId={selectedBonsaiId}
        onBack={() => setSelectedBonsaiId(null)}
      />
    );
  }

  return <BonsaiOverview />;
}

export default function App() {
  return (
    <AppProvider>
      <div style={{ minHeight: '100vh', background: '#0a0a0f', color: '#00ffcc', fontFamily: 'monospace' }}>
        <AppRouter />
      </div>
    </AppProvider>
  );
}
