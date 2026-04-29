import React, { useState } from 'react';
import { Plus, Trash2, UserPlus, Users, ShieldAlert, Edit2, Check, X as CloseIcon, Shield } from 'lucide-react';
import { Team, UserProfile, UserRole, Notification } from '../types';
import { db, OperationType, handleFirestoreError } from '../firebase';
import { collection, addDoc, deleteDoc, doc, updateDoc, arrayUnion, arrayRemove, query, where, getDocs } from 'firebase/firestore';
import { cn } from '../lib/utils';
import ConfirmationModal from './ConfirmationModal';

interface TeamsProps {
  teams: Team[];
  user: UserProfile | null;
  users: UserProfile[];
}

export default function Teams({ teams, user, users }: TeamsProps) {
  const [newTeamName, setNewTeamName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [isUpdatingTagMode, setIsUpdatingTagMode] = useState<string | null>(null);

  const isAdmin = user?.role === UserRole.ADMIN;
  const isTeamLeader = user?.role === UserRole.TEAM_LEADER;

  // Filter teams based on role
  const visibleTeams = isAdmin 
    ? teams 
    : teams.filter(t => t.id === user?.teamId);

  const addTeam = async () => {
    if (!newTeamName.trim() || isSubmitting || (!isAdmin && !isTeamLeader)) return;
    
    setIsSubmitting(true);
    try {
      const teamData: Omit<Team, 'id'> = {
        name: newTeamName.trim(),
        memberIds: [],
        clientIds: [],
      };
      await addDoc(collection(db, 'teams'), teamData);
      setNewTeamName('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'teams');
    } finally {
      setIsSubmitting(false);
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

  const startEditing = (team: Team) => {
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

  const setTeamLeader = async (teamId: string, leaderId: string) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'teams', teamId), {
        leaderId: leaderId
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `teams/${teamId}`);
    }
  };

  const handleToggleTagMode = async (targetUser: UserProfile) => {
    if (!user || isUpdatingTagMode) return;
    
    setIsUpdatingTagMode(targetUser.id);
    try {
      const newTagMode = !targetUser.isTagMode;
      
      // 1. Update user profile
      await updateDoc(doc(db, 'users', targetUser.id), {
        isTagMode: newTagMode
      });

      // 2. If activated, send notifications to all designers, Team Leaders, and Admins
      if (newTagMode) {
        const designers = users.filter(u => u.role === UserRole.DESIGNER && u.id !== targetUser.id);
        const teamLeaders = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === targetUser.teamId && u.id !== targetUser.id);
        
        // Use a Set to ensure unique recipient IDs
        const recipientIds = new Set([...designers.map(d => d.id), ...teamLeaders.map(tl => tl.id)]);
        
        // Notify all Admins - Directly query to ensure universal reach
        const adminQuery = query(collection(db, 'users'), where('role', '==', UserRole.ADMIN));
        const adminSnapshot = await getDocs(adminQuery);
        adminSnapshot.docs.forEach(doc => {
          if (doc.id !== user?.id) recipientIds.add(doc.id);
        });
        
        for (const recipientId of recipientIds) {
          await addDoc(collection(db, 'notifications'), {
            type: 'tag_mode_activated',
            fromUserId: targetUser.id,
            fromUserName: targetUser.fullName,
            toUserId: recipientId,
            status: 'unread',
            createdAt: Date.now(),
            message: `${targetUser.fullName} is now on Tag Mode. Click to view their design log and tag along!`
          } as Omit<Notification, 'id'>);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.id}`);
    } finally {
      setIsUpdatingTagMode(null);
    }
  };

  if (!isAdmin && !isTeamLeader && !user?.teamId) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-slate-500 dark:text-slate-400 space-y-4">
        <ShieldAlert size={48} className="text-amber-500" />
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">No Team Assigned</h2>
        <p>You haven't been assigned to any team yet.</p>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {isAdmin ? 'Manage Teams' : 'My Team'}
        </h1>
      </div>

      {(isAdmin || isTeamLeader) && (
        <div className="flex gap-2">
          <input
            type="text"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="Enter new team name..."
            disabled={isSubmitting}
            className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all shadow-sm placeholder:text-slate-400 dark:placeholder:text-slate-600 text-slate-900 dark:text-white disabled:opacity-50"
          />
          <button
            onClick={addTeam}
            disabled={isSubmitting || !newTeamName.trim()}
            className="flex items-center gap-2 bg-indigo-600 text-white px-6 py-2.5 rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 dark:shadow-none font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={20} />
            {isSubmitting ? 'Adding...' : 'Add Team'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {visibleTeams.map((team) => {
          const teamMembers = users.filter(u => u.teamId === team.id);
          
          return (
            <div key={team.id} className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center">
                <div className="flex items-center gap-2 flex-1 mr-2">
                  <Users size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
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
                        onClick={() => startEditing(team)}
                        className="text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors p-1"
                        title="Edit Name"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => setConfirmDelete(team.id)}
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
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Members ({teamMembers.length})</p>
                  <div className="max-h-60 overflow-y-auto space-y-1">
                    {teamMembers.map((member) => (
                      <div key={member.id} className="flex justify-between items-center text-sm text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 rounded">
                        <div className="flex items-center gap-2">
                          <div className={cn(
                            "w-2 h-2 rounded-full",
                            member.role === UserRole.TEAM_LEADER ? "bg-amber-500" : "bg-indigo-500"
                          )} />
                          <span>{member.fullName}</span>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] px-1.5 py-0.5 bg-slate-200 dark:bg-slate-700 rounded text-slate-500 dark:text-slate-400">
                              {member.role}
                            </span>
                            {member.id === team.leaderId && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 rounded flex items-center gap-1 font-bold">
                                <Shield size={10} /> LEADER
                              </span>
                            )}
                            {member.isTagMode && (
                              <span className="text-[10px] px-1.5 py-0.5 bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 rounded flex items-center gap-1 font-bold">
                                <Shield size={10} /> TAG MODE
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {isAdmin && member.role === UserRole.TEAM_LEADER && member.id !== team.leaderId && (
                            <button
                              onClick={() => setTeamLeader(team.id, member.id)}
                              className="text-[10px] text-indigo-600 hover:underline font-medium"
                            >
                              Set as Leader
                            </button>
                          )}
                          {(isAdmin || (isTeamLeader && user?.teamId === team.id)) && member.role === UserRole.DESIGNER && (
                            <button
                              onClick={() => handleToggleTagMode(member)}
                              disabled={isUpdatingTagMode === member.id}
                              className={cn(
                                "relative inline-flex h-4 w-8 items-center rounded-full transition-colors focus:outline-none",
                                member.isTagMode ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-600"
                              )}
                              title={member.isTagMode ? "Deactivate Tag Mode" : "Activate Tag Mode"}
                            >
                              <span
                                className={cn(
                                  "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                                  member.isTagMode ? "translate-x-4" : "translate-x-1"
                                )}
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {teamMembers.length === 0 && (
                      <p className="text-sm text-slate-400 dark:text-slate-500 italic">No members assigned yet</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmationModal
        isOpen={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && deleteTeam(confirmDelete)}
        title="Delete Team"
        message="Are you sure you want to delete this team? All members will be unassigned."
        confirmText="Delete Team"
      />
    </div>
  );
}
