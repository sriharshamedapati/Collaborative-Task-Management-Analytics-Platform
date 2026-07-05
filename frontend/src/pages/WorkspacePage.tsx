import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Plus, LayoutGrid } from 'lucide-react';
import { Project } from '../types';
import api from '../services/api';

export function WorkspacePage() {
  const { slug } = useParams<{ slug: string }>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [workspaceId, setWorkspaceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  useEffect(() => {
    api.get('/workspaces').then(res => {
      const ws = res.data.data.workspaces.find((w: { slug: string }) => w.slug === slug);
      if (ws) {
        setWorkspaceId(ws.id);
        return api.get(`/workspaces/${ws.id}/projects`);
      }
    }).then(res => {
      if (res) { setProjects(res.data.data.projects); }
      setLoading(false);
    });
  }, [slug]);

  const handleCreate = async () => {
    const res = await api.post(`/workspaces/${workspaceId}/projects`, { name: newName, description: newDesc });
    setProjects(prev => [...prev, res.data.data.project]);
    setShowCreate(false);
    setNewName('');
    setNewDesc('');
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" /></div>;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Projects</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          <Plus size={16} /> New Project
        </button>
      </div>

      {showCreate && (
        <div className="mb-6 p-4 border rounded-lg bg-gray-50">
          <h3 className="font-medium mb-3">Create Project</h3>
          <div className="space-y-2">
            <input className="w-full border rounded px-3 py-2 text-sm" placeholder="Project name" value={newName} onChange={e => setNewName(e.target.value)} />
            <input className="w-full border rounded px-3 py-2 text-sm" placeholder="Description (optional)" value={newDesc} onChange={e => setNewDesc(e.target.value)} />
            <div className="flex gap-2">
              <button onClick={handleCreate} className="bg-blue-600 text-white px-4 py-2 rounded text-sm">Create</button>
              <button onClick={() => setShowCreate(false)} className="border px-4 py-2 rounded text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {projects.map(proj => (
          <Link
            key={proj.id}
            to={`/workspaces/${slug}/projects/${proj.id}`}
            className="block p-5 bg-white rounded-xl border hover:shadow-md transition-shadow"
          >
            <div className="flex items-start gap-3">
              <LayoutGrid size={20} className="text-blue-500 mt-0.5" />
              <div>
                <h3 className="font-semibold text-gray-900">{proj.name}</h3>
                {proj.description && <p className="text-sm text-gray-500 mt-1">{proj.description}</p>}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
