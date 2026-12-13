import { Routes, Route, Navigate } from 'react-router-dom';
import MapView from './pages/MapView';
import UploadPage from './pages/UploadPage';
import AlbumDetail from './pages/AlbumDetail';

export default function App() {
  return (
    <div className="app-content">
      <Routes>
        <Route path="/" element={<Navigate to="/tripmap" replace />} />
        <Route path="/tripmap" element={<MapView />} />
        <Route path="/tripmap/upload" element={<UploadPage />} />
        <Route path="/tripmap/album/:id" element={<AlbumDetail />} />
      </Routes>
    </div>
  );
}
