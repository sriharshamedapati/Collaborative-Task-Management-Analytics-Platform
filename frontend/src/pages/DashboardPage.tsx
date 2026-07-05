import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Users } from 'lucide-react';
import { Workspace } from '../types';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';

export function DashboardPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const { user } = useAuthStore();

  useEffect(() => {
    api.get('/workspaces').then(res => {
      setWorkspaces(res.data.data.workspaces);
      setLoading(false);
    });
  }, []);

  const handleCreate = async () => {
    try {
      const res = await api.post('/workspaces', { name: newName, slug: newSlug });
      setWorkspaces(prev => [...prev, res.data.data.workspace]);
      setShowCreate(false);
      setNewName('');
      setNewSlug('');
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Workspaces</h1>
          <p className="text-sm text-gray-500 mt-1">Welcome back, {user?.username}</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          <Plus size={16} /> New Workspace
        </button>
      </div>

      {showCreate && (
        <div className="mb-6 p-4 border rounded-lg bg-gray-50">
          <h3 className="font-medium mb-3">Create Workspace</h3>
          <div className="flex gap-3">
            <input
              className="flex-1 border rounded px-3 py-2 text-sm"
              placeholder="Workspace name"
              value={newName}
              onChange={e => {
                setNewName(e.target.value);
                setNewSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '-'));
              }}
            />
            <input
              className="flex-1 border rounded px-3 py-2 text-sm"
              placeholder="slug"
              value={newSlug}
              onChange={e => setNewSlug(e.target.value)}
            />
            <button onClick={handleCreate} className="bg-blue-600 text-white px-4 py-2 rounded text-sm">Create</button>
            <button onClick={() => setShowCreate(false)} className="border px-4 py-2 rounded text-sm">Cancel</button>
          </div>
        </div>
      )}

      {workspaces.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <p>No workspaces yet. Create your first one!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {workspaces.map(ws => (
            <Link
              key={ws.id}
              to={`/workspaces/${ws.slug}`}
              className="block p-5 bg-white rounded-xl border hover:shadow-md transition-shadow"
            >
              <h3 className="font-semibold text-gray-900">{ws.name}</h3>
              <p className="text-sm text-gray-400 mt-1">/{ws.slug}</p>
              <div className="flex items-center gap-1 mt-3 text-sm text-gray-500">
                <Users size={14} />
                <span>{ws.memberCount} member{ws.memberCount !== 1 ? 's' : ''}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
