import React, { useState } from 'react';
import { Plus, Trash2, Building2, ShieldAlert, Users, Edit2, Check, X as CloseIcon } from 'lucide-react';
import { Team, UserProfile, UserRole, Client } from '../types';
import { db, OperationType, handleFirestoreError } from '../firebase';
import { doc, updateDoc, arrayUnion, arrayRemove, collection, addDoc, deleteDoc } from 'firebase/firestore';
import ConfirmationModal from './ConfirmationModal';

interface ClientsProps {
  teams: Team[];
  user: UserProfile | null;
  clients: Client[];
  users: UserProfile[];
}

export default function Clients({ teams, user, clients, users }: ClientsProps) {
  const [newClientName, setNewClientName] = useState<{ [key: string]: string }>({});
  const [globalNewClientName, setGlobalNewClientName] = useState('');
  const [confirmDeleteTeam, setConfirmDeleteTeam] = useState<string | null>(null);
  const [confirmRemoveClient, setConfirmRemoveClient] = useState<{ teamId: string, clientId: string } | null>(null);
  const [confirmDeleteClientGlobally, setConfirmDeleteClientGlobally] = useState<string | null>(null);
  
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editClientName, setEditClientName] = useState('');
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = user?.role === UserRole.ADMIN;
  const isTeamLeader = user?.role === UserRole.TEAM_LEADER;

  const addClientGlobally = async () => {
    if (!globalNewClientName.trim() || (!isAdmin && !isTeamLeader)) return;
    
    try {
      const existing = clients.find(c => c.name.toLowerCase() === globalNewClientName.trim().toLowerCase());
      if (existing) {
        alert('Client already exists globally.');
        return;
      }

      await addDoc(collection(db, 'clients'), { name: globalNewClientName.trim() });
      setGlobalNewClientName('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'clients');
    }
  };

  // Filter teams based on role
  const visibleTeams = isAdmin 
    ? teams 
    : isTeamLeader 
      ? teams.filter(t => t.id === user?.teamId)
      : [];

  const addClient = async (teamId: string) => {
    const name = newClientName[teamId]?.trim();
    if (!name) return;
    
    // Check permission
    if (!isAdmin && !(isTeamLeader && user?.teamId === teamId)) return;

    try {
      // 1. Check if client already exists in the global clients collection
      let clientId = clients.find(c => c.name.toLowerCase() === name.toLowerCase())?.id;

      // 2. If not, create it
      if (!clientId) {
        const clientRef = await addDoc(collection(db, 'clients'), { name });
        clientId = clientRef.id;
      }

      // 3. Add the client ID to the team's clientIds array
      const teamRef = doc(db, 'teams', teamId);
      await updateDoc(teamRef, {
        clientIds: arrayUnion(clientId)
      });
      
      setNewClientName({ ...newClientName, [teamId]: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}`);
    }
  };

  const removeClient = async (teamId: string, clientId: string) => {
    // Check permission
    if (!isAdmin && !(isTeamLeader && user?.teamId === teamId)) return;

    try {
      const teamRef = doc(db, 'teams', teamId);
      await updateDoc(teamRef, {
        clientIds: arrayRemove(clientId)
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}`);
    }
  };

  const deleteClientGlobally = async (clientId: string) => {
    if (!isAdmin) return;

    try {
      // 1. Delete the client document
      await deleteDoc(doc(db, 'clients', clientId));
      
      // 2. Remove the client ID from all teams
      for (const team of teams) {
        if (team.clientIds?.includes(clientId)) {
          await updateDoc(doc(db, 'teams', team.id), {
            clientIds: arrayRemove(clientId)
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `clients/${clientId}`);
    }
  };

  const cleanupUnknownClients = async () => {
    if (!isAdmin) return;
    if (!window.confirm('This will remove all "Unknown Client" entries from all teams. Continue?')) return;

    try {
      for (const team of teams) {
        const validClientIds = (team.clientIds || []).filter(id => clients.some(c => c.id === id));
        if (validClientIds.length !== (team.clientIds || []).length) {
          await updateDoc(doc(db, 'teams', team.id), {
            clientIds: validClientIds
          });
        }
      }
      alert('Cleanup complete.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'teams');
    }
  };

  const deleteTeam = async (id: string) => {
    if (!isAdmin && !(isTeamLeader && user?.teamId === id)) return;
    
    try {
      // 1. Find all users in this team and clear their teamId
      const teamMembers = users.filter(u => u.teamId === id);
      for (const member of teamMembers) {
        await updateDoc(doc(db, 'users', member.id), {
          teamId: null
        });
      }

      // 2. Delete the team document
      await deleteDoc(doc(db, 'teams', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `teams/${id}`);
    }
  };

  const startEditingClient = (client: Client) => {
    setEditingClientId(client.id);
    setEditClientName(client.name);
  };

  const saveClientName = async (id: string) => {
    if (!editClientName.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await updateDoc(doc(db, 'clients', id), {
        name: editClientName.trim()
      });
      setEditingClientId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `clients/${id}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditingTeam = (team: Team) => {
    setEditingTeamId(team.id);
    setEditTeamName(team.name);
  };

  const saveTeamName = async (id: string) => {
    if (!editTeamName.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await updateDoc(doc(db, 'teams', id), {
        name: editTeamName.trim()
      });
      setEditingTeamId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${id}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isAdmin && !isTeamLeader) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-slate-500 dark:text-slate-400 space-y-4">
        <ShieldAlert size={48} className="text-amber-500" />
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Access Denied</h2>
        <p>Only administrators and team leaders can manage clients.</p>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-8">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Client Management
        </h1>
      </div>

      {(isAdmin || isTeamLeader) && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="text-indigo-600" size={20} />
              All Registered Clients ({clients.length})
            </h2>
            <div className="flex items-center gap-4">
              {isAdmin && (
                <button
                  onClick={cleanupUnknownClients}
                  className="text-xs font-semibold text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300 transition-colors"
                  title="Remove clients that no longer exist from all teams"
                >
                  Clean up "Unknown Clients"
                </button>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={globalNewClientName}
                  onChange={(e) => setGlobalNewClientName(e.target.value)}
                  placeholder="New client name..."
                  className="text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-slate-300 dark:placeholder:text-slate-600 text-slate-900 dark:text-white"
                />
                <button
                  onClick={addClientGlobally}
                  className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors"
                >
                  <Plus size={18} />
                </button>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {clients.map(client => (
              <div key={client.id} className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between items-center group">
                {editingClientId === client.id ? (
                  <div className="flex items-center gap-1 flex-1">
                    <input
                      type="text"
                      value={editClientName}
                      onChange={(e) => setEditClientName(e.target.value)}
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-white"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveClientName(client.id);
                        if (e.key === 'Escape') setEditingClientId(null);
                      }}
                    />
                    <button 
                      onClick={() => saveClientName(client.id)}
                      className="text-green-600 hover:text-green-700 p-1"
                      disabled={isSubmitting}
                    >
                      <Check size={16} />
                    </button>
                    <button 
                      onClick={() => setEditingClientId(null)}
                      className="text-slate-400 hover:text-slate-600 p-1"
                    >
                      <CloseIcon size={16} />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{client.name}</span>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                      <button
                        onClick={() => startEditingClient(client)}
                        className="text-slate-400 hover:text-indigo-600 p-1"
                        title="Edit Name"
                      >
                        <Edit2 size={14} />
                      </button>
                      {isAdmin && (
                        <button 
                          onClick={() => setConfirmDeleteClientGlobally(client.id)}
                          className="text-slate-400 hover:text-red-600 p-1"
                          title="Delete Globally"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
            {clients.length === 0 && (
              <p className="col-span-full text-sm text-slate-500 italic">No clients registered yet.</p>
            )}
          </div>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Users className="text-indigo-600" size={20} />
          {isAdmin ? 'Assign Clients to Teams' : 'My Team Clients'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {visibleTeams.map((team) => (
            <div key={team.id} className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                <div className="flex items-center gap-2 flex-1 mr-2">
                  <Building2 size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                  {editingTeamId === team.id ? (
                    <div className="flex items-center gap-1 flex-1">
                      <input
                        type="text"
                        value={editTeamName}
                        onChange={(e) => setEditTeamName(e.target.value)}
                        className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-white"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveTeamName(team.id);
                          if (e.key === 'Escape') setEditingTeamId(null);
                        }}
                      />
                      <button 
                        onClick={() => saveTeamName(team.id)}
                        className="text-green-600 hover:text-green-700 p-1"
                        disabled={isSubmitting}
                      >
                        <Check size={16} />
                      </button>
                      <button 
                        onClick={() => setEditingTeamId(null)}
                        className="text-slate-400 hover:text-slate-600 p-1"
                      >
                        <CloseIcon size={16} />
                      </button>
                    </div>
                  ) : (
                    <h3 className="font-semibold text-slate-900 dark:text-white truncate">{team.name}</h3>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {(isAdmin || (isTeamLeader && user?.teamId === team.id)) && editingTeamId !== team.id && (
                    <>
                      <button
                        onClick={() => startEditingTeam(team)}
                        className="text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors p-1"
                        title="Edit Name"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => setConfirmDeleteTeam(team.id)}
                        className="text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 transition-colors p-1"
                        title="Delete Team"
                      >
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="p-4 space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Assigned Clients ({(team.clientIds || []).length})</p>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {(team.clientIds || []).map((clientId) => {
                      const client = clients.find(c => c.id === clientId);
                      return (
                        <div key={clientId} className="flex justify-between items-center text-sm text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded group/client">
                          {editingClientId === clientId ? (
                            <div className="flex items-center gap-1 flex-1">
                              <input
                                type="text"
                                value={editClientName}
                                onChange={(e) => setEditClientName(e.target.value)}
                                className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-white"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveClientName(clientId);
                                  if (e.key === 'Escape') setEditingClientId(null);
                                }}
                              />
                              <button 
                                onClick={() => saveClientName(clientId)}
                                className="text-green-600 hover:text-green-700 p-0.5"
                                disabled={isSubmitting}
                              >
                                <Check size={12} />
                              </button>
                              <button 
                                onClick={() => setEditingClientId(null)}
                                className="text-slate-400 hover:text-slate-600 p-0.5"
                              >
                                <CloseIcon size={12} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="truncate">{client?.name || 'Unknown Client'}</span>
                              <div className="flex items-center gap-1 opacity-0 group-hover/client:opacity-100 transition-all">
                                <button
                                  onClick={() => client && startEditingClient(client)}
                                  className="text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5"
                                  title="Edit Name"
                                >
                                  <Edit2 size={12} />
                                </button>
                                <button
                                  onClick={() => setConfirmRemoveClient({ teamId: team.id, clientId })}
                                  className="text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 p-0.5"
                                  title="Remove from Team"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                    {(!team.clientIds || team.clientIds.length === 0) && (
                      <p className="text-sm text-slate-400 dark:text-slate-500 italic">No clients assigned yet</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newClientName[team.id] || ''}
                    onChange={(e) => setNewClientName({ ...newClientName, [team.id]: e.target.value })}
                    placeholder="Add client name..."
                    className="flex-1 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-slate-300 dark:placeholder:text-slate-600 text-slate-900 dark:text-white"
                  />
                  <button
                    onClick={() => addClient(team.id)}
                    className="p-2 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {visibleTeams.length === 0 && (
            <div className="col-span-full py-12 text-center text-slate-500 dark:text-slate-400">
              No teams found to manage.
            </div>
          )}
        </div>
      </div>

      <ConfirmationModal
        isOpen={confirmDeleteTeam !== null}
        onClose={() => setConfirmDeleteTeam(null)}
        onConfirm={() => confirmDeleteTeam && deleteTeam(confirmDeleteTeam)}
        title="Delete Team"
        message="Are you sure you want to delete this team? All members will be unassigned."
        confirmText="Delete Team"
      />

      <ConfirmationModal
        isOpen={confirmRemoveClient !== null}
        onClose={() => setConfirmRemoveClient(null)}
        onConfirm={() => confirmRemoveClient && removeClient(confirmRemoveClient.teamId, confirmRemoveClient.clientId)}
        title="Remove Client"
        message={`Are you sure you want to remove this client from the team?`}
        confirmText="Remove Client"
      />

      <ConfirmationModal
        isOpen={confirmDeleteClientGlobally !== null}
        onClose={() => setConfirmDeleteClientGlobally(null)}
        onConfirm={() => confirmDeleteClientGlobally && deleteClientGlobally(confirmDeleteClientGlobally)}
        title="Delete Client Globally"
        message="Are you sure you want to PERMANENTLY delete this client? This will remove them from ALL teams."
        confirmText="Delete Globally"
      />
    </div>
  );
}
