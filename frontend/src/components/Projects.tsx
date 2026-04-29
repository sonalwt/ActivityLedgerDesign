import React, { useState, useEffect } from 'react';
import { 
  FolderPlus, 
  Folder, 
  Search, 
  Plus, 
  LayoutGrid, 
  List as ListIcon, 
  Users, 
  History, 
  ChevronRight, 
  ArrowLeft,
  FileText,
  Link as LinkIcon,
  Globe,
  Star,
  ExternalLink,
  Trash2,
  X,
  PlusCircle,
  MoreVertical,
  Archive,
  BarChart2,
  Image as ImageIcon
} from 'lucide-react';
import { Project, Client, Task, UserProfile, UserRole, ProjectResource, Team, TaskStatus } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { arrayUnion, arrayRemove, collection, addDoc, updateDoc, doc, query, where, getDocs, orderBy, onSnapshot, serverTimestamp, deleteDoc, increment, limit } from 'firebase/firestore';
import Analytics from './Analytics';
import Portfolio from './Portfolio';
import { format } from 'date-fns';
import { cn } from '../lib/utils';
import DesignLog from './DesignLog';
import ConfirmationModal from './ConfirmationModal';

interface ProjectsProps {
  user: UserProfile;
  clients: Client[];
  users: UserProfile[];
  tasks: Task[];
  projects: Project[];
  teams: Team[];
  setTasks: React.Dispatch<React.SetStateAction<Task[]>>;
  onStatusChange: (id: string, newStatus: TaskStatus, openFileLink?: string) => void;
  onAddFeedback: (taskId: string, comment: string) => void;
  onFeedbackAction: (taskId: string, action: 'accepted' | 'resolved') => void;
  onToggleFavourite: (taskId: string) => void;
  onImageClick: (taskId: string) => void;
}

export default function Projects({ 
  user, clients, users, tasks, projects, teams,
  setTasks, onStatusChange, onAddFeedback, onFeedbackAction, onToggleFavourite, onImageClick
}: ProjectsProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newProject, setNewProject] = useState({ name: '', clientId: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'log' | 'resources' | 'portfolio' | 'analytics' | 'collabs'>('log');
  const [projectToDelete, setProjectToDelete] = useState<string | null>(null);
  const [resourceToDelete, setResourceToDelete] = useState<string | null>(null);
  const [collabToRemove, setCollabToRemove] = useState<string | null>(null);
  
  // Resources state
  const [resources, setResources] = useState<ProjectResource[]>([]);
  const [newResource, setNewResource] = useState({ name: '', url: '', description: '', isImportant: false });
  const [isAddingResource, setIsAddingResource] = useState(false);
  
  // Collaboration state
  const [isAddingCollab, setIsAddingCollab] = useState(false);
  const [searchUser, setSearchUser] = useState('');

  useEffect(() => {
    if (selectedProjectId && activeTab === 'resources') {
      const q = query(
        collection(db, 'projects', selectedProjectId, 'resources'), 
        orderBy('uploadedAt', 'desc')
      );
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setResources(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ProjectResource)));
      });
      return () => unsubscribe();
    }
  }, [selectedProjectId, activeTab]);

  const handleCreateProject = async () => {
    if (!newProject.name.trim() || !newProject.clientId) return;
    
    try {
      await addDoc(collection(db, 'projects'), {
        name: newProject.name.trim(),
        clientId: newProject.clientId,
        teamId: user.teamId || '',
        creatorId: user.id,
        collaboratorIds: [],
        status: 'active',
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
      setIsCreating(false);
      setNewProject({ name: '', clientId: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'projects');
    }
  };

  const handleAddResource = async () => {
    if (!selectedProjectId || !newResource.name.trim() || !newResource.url.trim()) return;

    try {
      await addDoc(collection(db, 'projects', selectedProjectId, 'resources'), {
        projectId: selectedProjectId,
        name: newResource.name.trim(),
        url: newResource.url.trim(),
        description: newResource.description.trim(),
        isImportant: newResource.isImportant,
        uploadedBy: user.id,
        uploadedByName: user.fullName,
        uploadedAt: Date.now()
      });
      setNewResource({ name: '', url: '', description: '', isImportant: false });
      setIsAddingResource(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `projects/${selectedProjectId}/resources`);
    }
  };

  const toggleResourceImportant = async (resource: ProjectResource) => {
    if (!selectedProjectId) return;
    try {
      await updateDoc(doc(db, 'projects', selectedProjectId, 'resources', resource.id), {
        isImportant: !resource.isImportant
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `projects/${selectedProjectId}/resources/${resource.id}`);
    }
  };

  const handleAddCollab = async (targetUserId: string) => {
    if (!selectedProjectId) return;
    try {
      await updateDoc(doc(db, 'projects', selectedProjectId), {
        collaboratorIds: arrayUnion(targetUserId)
      });
      setIsAddingCollab(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `projects/${selectedProjectId}`);
    }
  };

  const removeCollab = async (targetUserId: string) => {
    if (!selectedProjectId) return;
    try {
      await updateDoc(doc(db, 'projects', selectedProjectId), {
        collaboratorIds: arrayRemove(targetUserId)
      });
      setCollabToRemove(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `projects/${selectedProjectId}`);
    }
  };

  const deleteResource = async (resourceId: string) => {
    if (!selectedProjectId) return;
    try {
      await deleteDoc(doc(db, 'projects', selectedProjectId, 'resources', resourceId));
      setResourceToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `projects/${selectedProjectId}/resources/${resourceId}`);
    }
  };

  const handleDeleteProject = async (projectId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const project = projects.find(p => p.id === projectId);
    if (!project) return;
    
    try {
      // 1. Delete associated tasks
      const tasksQuery = query(collection(db, 'tasks'), where('projectId', '==', projectId));
      const tasksSnapshot = await getDocs(tasksQuery);
      const taskDeletePromises = tasksSnapshot.docs.map(taskDoc => deleteDoc(taskDoc.ref));
      
      // 2. Delete project resources (subcollection)
      const resourcesQuery = query(collection(db, 'projects', projectId, 'resources'));
      const resourcesSnapshot = await getDocs(resourcesQuery);
      const resourceDeletePromises = resourcesSnapshot.docs.map(resDoc => deleteDoc(resDoc.ref));
      
      // Execute all deletions
      await Promise.all([...taskDeletePromises, ...resourceDeletePromises]);
      
      // 3. Delete the project document
      await deleteDoc(doc(db, 'projects', projectId));
      
      if (selectedProjectId === projectId) {
        setSelectedProjectId(null);
      }
      setProjectToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
    }
  };

  const getInactivityText = (timestamp?: number) => {
    if (!timestamp) return 'No activity';
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  // Grouping projects by brand
  const groupedProjects = clients.reduce((acc, client) => {
    const clientProjects = projects.filter(p => p.clientId === client.id && 
      (p.name.toLowerCase().includes(searchQuery.toLowerCase()) || client.name.toLowerCase().includes(searchQuery.toLowerCase())));
    if (clientProjects.length > 0) {
      acc[client.id] = {
        name: client.name,
        projects: clientProjects
      };
    }
    return acc;
  }, {} as Record<string, { name: string, projects: Project[] }>);

  const selectedProject = projects.find(p => p.id === selectedProjectId);
  const projectClient = selectedProject ? clients.find(c => c.id === selectedProject.clientId) : null;
  const projectTasks = tasks.filter(t => t.projectId === selectedProjectId);

  const modals = (
    <>
      <ConfirmationModal 
        isOpen={projectToDelete !== null}
        onClose={() => setProjectToDelete(null)}
        onConfirm={() => projectToDelete && handleDeleteProject(projectToDelete)}
        title="Delete Project"
        message={`Are you sure you want to delete "${projects.find(p => p.id === projectToDelete)?.name}"? All project data will be permanently removed.`}
        confirmText="Delete Project"
      />

      <ConfirmationModal 
        isOpen={resourceToDelete !== null}
        onClose={() => setResourceToDelete(null)}
        onConfirm={() => resourceToDelete && deleteResource(resourceToDelete)}
        title="Delete Resource"
        message="Are you sure you want to remove this resource link?"
        confirmText="Delete"
      />

      <ConfirmationModal 
        isOpen={collabToRemove !== null}
        onClose={() => setCollabToRemove(null)}
        onConfirm={() => collabToRemove && removeCollab(collabToRemove)}
        title="Remove Collaborator"
        message="Are you sure you want to remove this designer from the project?"
        confirmText="Remove"
      />
    </>
  );

  if (selectedProjectId && selectedProject) {
    return (
      <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-950">
        {/* Project Header */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-4 sticky top-0 z-10 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <button 
                onClick={() => setSelectedProjectId(null)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-slate-500"
              >
                <ArrowLeft size={20} />
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest">{projectClient?.name}</span>
                  <ChevronRight size={14} className="text-slate-300" />
                  <h1 className="text-xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">{selectedProject.name}</h1>
                </div>
                <p className="text-xs text-slate-400 font-medium">{projectTasks.length} tasks in this project</p>
              </div>
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button 
                onClick={() => setActiveTab('log')}
                className={cn(
                  "flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  activeTab === 'log' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                <ListIcon size={14} />
                Design Log
              </button>
              <button 
                onClick={() => setActiveTab('resources')}
                className={cn(
                  "flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  activeTab === 'resources' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                <Globe size={14} />
                Resources
              </button>
              <button 
                onClick={() => setActiveTab('portfolio')}
                className={cn(
                  "flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  activeTab === 'portfolio' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                <ImageIcon size={14} />
                Portfolio
              </button>
              <button 
                onClick={() => setActiveTab('analytics')}
                className={cn(
                  "flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  activeTab === 'analytics' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                <BarChart2 size={14} />
                Analysis
              </button>
              <button 
                onClick={() => setActiveTab('collabs')}
                className={cn(
                  "flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  activeTab === 'collabs' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                <Users size={14} />
                Collaborators
              </button>
            </div>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-auto">
          {activeTab === 'log' && (
            <DesignLog 
              tasks={tasks}
              setTasks={setTasks}
              teams={teams}
              users={users}
              clients={clients}
              projects={projects}
              user={user}
              filterProjectId={selectedProjectId}
              onStatusChange={onStatusChange}
              onAddFeedback={onAddFeedback}
              onFeedbackAction={onFeedbackAction}
              onToggleFavourite={onToggleFavourite}
              onImageClick={onImageClick}
            />
          )}

          {activeTab === 'resources' && (
            <div className="p-6 max-w-5xl mx-auto space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">Project Resources</h2>
                  <p className="text-sm text-slate-500">Working files, Drive links, and important archives</p>
                </div>
                <button 
                  onClick={() => setIsAddingResource(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-600/20 hover:scale-105 active:scale-95 transition-all"
                >
                  <PlusCircle size={18} />
                  Add Link
                </button>
              </div>

              {/* Resources List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {resources.map(res => (
                  <div 
                    key={res.id} 
                    className={cn(
                      "group bg-white dark:bg-slate-900 border-2 rounded-2xl p-4 transition-all hover:shadow-xl",
                      res.isImportant ? "border-indigo-500/20 shadow-lg shadow-indigo-500/5 bg-indigo-50/10 dark:bg-indigo-900/5" : "border-slate-100 dark:border-slate-800"
                    )}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-12 h-12 rounded-xl flex items-center justify-center shadow-sm transition-transform group-hover:scale-110",
                          res.isImportant ? "bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40" : "bg-slate-100 text-slate-400 dark:bg-slate-800"
                        )}>
                          {res.url.includes('drive.google') ? <Globe size={24} /> : <LinkIcon size={24} />}
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 transition-colors">{res.name}</h4>
                          <p className="text-xs text-slate-500 line-clamp-1">{res.description || 'No description provided'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button 
                          onClick={() => toggleResourceImportant(res)}
                          className={cn(
                            "p-2 rounded-lg transition-colors",
                            res.isImportant ? "text-amber-500 bg-amber-50 dark:bg-amber-900/20" : "text-slate-300 hover:text-amber-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                          )}
                        >
                          <Star size={16} fill={res.isImportant ? "currentColor" : "none"} />
                        </button>
                        <button 
                          onClick={() => setResourceToDelete(res.id)}
                          className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-colors"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                    
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold">
                          {res.uploadedByName.charAt(0)}
                        </div>
                        <span className="text-[10px] text-slate-400 font-medium">Added by {res.uploadedByName}</span>
                      </div>
                      <a 
                        href={res.url} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-[10px] font-black text-indigo-600 uppercase tracking-widest hover:underline"
                      >
                        Open Link
                        <ExternalLink size={10} />
                      </a>
                    </div>
                  </div>
                ))}
                
                {resources.length === 0 && (
                  <div className="col-span-full py-12 flex flex-col items-center justify-center text-slate-400 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
                    <Globe size={48} className="mb-4 opacity-20" />
                    <p className="text-sm font-medium italic">No working resources shared yet</p>
                    <button 
                      onClick={() => setIsAddingResource(true)}
                      className="mt-4 text-xs font-black text-indigo-600 uppercase tracking-widest hover:underline"
                    >
                      Share first resource
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'portfolio' && (
            <Portfolio 
              tasks={projectTasks}
              teams={teams}
              users={users}
              user={user}
              clients={clients}
              projects={projects}
              filterProjectId={selectedProjectId}
              onStatusChange={onStatusChange}
              onAddFeedback={onAddFeedback}
              onFeedbackAction={onFeedbackAction}
              onToggleFavourite={onToggleFavourite}
            />
          )}

          {activeTab === 'analytics' && (
            <Analytics 
              tasks={projectTasks}
              teams={teams}
              users={users}
              clients={clients}
              projects={projects}
              attendance={[]}
              filterProjectId={selectedProjectId}
              onFilterClient={() => {
                // Future: allow switching to client wide analytics
              }}
            />
          )}

          {activeTab === 'collabs' && (
            <div className="p-6 max-w-5xl mx-auto space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">Project Team</h2>
                  <p className="text-sm text-slate-500">Manage designers working on this project</p>
                </div>
                <button 
                  onClick={() => setIsAddingCollab(true)}
                  className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-600/20 hover:scale-105 active:scale-95 transition-all"
                >
                  <Users size={18} />
                  Add Collaborator
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[selectedProject.creatorId, ...selectedProject.collaboratorIds].map((uid, idx) => {
                  const designer = users.find(u => u.id === uid);
                  if (!designer) return null;
                  const isCreator = uid === selectedProject.creatorId;
                  
                  return (
                    <div key={uid} className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-100 dark:border-slate-800 shadow-sm">
                      <div className="flex items-center justify-between mb-4">
                        <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-lg border-2 border-white dark:border-slate-800 shadow-sm">
                          {designer.fullName.charAt(0)}
                        </div>
                        <div className="flex items-center gap-2">
                          {isCreator && (
                            <span className="bg-amber-100 text-amber-600 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-widest">
                              Owner
                            </span>
                          )}
                          {!isCreator && (
                            <button 
                              onClick={() => setCollabToRemove(uid)}
                              className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-colors"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </div>
                      <h4 className="font-bold text-slate-900 dark:text-white">{designer.fullName}</h4>
                      <p className="text-xs text-slate-400 uppercase font-black tracking-widest mt-1">{designer.role}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Modal for adding resource */}
        {isAddingResource && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">Add Project Asset</h3>
                <button onClick={() => setIsAddingResource(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Resource Name</label>
                  <input 
                    type="text"
                    value={newResource.name}
                    onChange={(e) => setNewResource({...newResource, name: e.target.value})}
                    placeholder="e.g. Master Drive Folder, Branding Guide"
                    className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-2xl px-4 py-3 text-sm transition-all"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Resource URL</label>
                  <input 
                    type="url"
                    value={newResource.url}
                    onChange={(e) => setNewResource({...newResource, url: e.target.value})}
                    placeholder="Paste link here..."
                    className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-2xl px-4 py-3 text-sm transition-all"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Short Description (Optional)</label>
                  <textarea 
                    value={newResource.description}
                    onChange={(e) => setNewResource({...newResource, description: e.target.value})}
                    placeholder="Briefly describe what's inside..."
                    className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-2xl px-4 py-3 text-sm transition-all h-24 resize-none"
                  />
                </div>
                <label className="flex items-center gap-3 p-4 bg-slate-50 dark:bg-slate-800 rounded-2xl cursor-pointer hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-all">
                  <input 
                    type="checkbox"
                    checked={newResource.isImportant}
                    onChange={(e) => setNewResource({...newResource, isImportant: e.target.checked})}
                    className="w-5 h-5 rounded-lg border-2 border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">Pin as Important</p>
                    <p className="text-[10px] text-slate-500">Will be highlighted and star-marked for the team</p>
                  </div>
                </label>
              </div>
              <div className="p-6 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex gap-3">
                <button 
                  onClick={() => setIsAddingResource(false)}
                  className="flex-1 py-3 text-sm font-bold text-slate-500 hover:text-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button 
                  disabled={!newResource.name.trim() || !newResource.url.trim()}
                  onClick={handleAddResource}
                  className="flex-1 bg-indigo-600 text-white py-3 rounded-2xl text-sm font-bold shadow-lg shadow-indigo-600/20 hover:opacity-90 disabled:opacity-50 transition-all"
                >
                  Save Resource
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal for adding collaborator */}
        {isAddingCollab && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm shadow-[0_0_100px_rgba(0,0,0,0.5)]">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">Add Collaborator</h3>
                <button onClick={() => setIsAddingCollab(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input 
                    type="text"
                    value={searchUser}
                    onChange={(e) => setSearchUser(e.target.value)}
                    placeholder="Search users..."
                    className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 rounded-xl pl-10 pr-4 py-2.5 text-sm transition-all"
                  />
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
                  {users
                    .filter(u => 
                      u.id !== user.id && 
                      u.id !== selectedProject.creatorId &&
                      !selectedProject.collaboratorIds.includes(u.id) &&
                      (u.fullName.toLowerCase().includes(searchUser.toLowerCase()) || u.email.toLowerCase().includes(searchUser.toLowerCase()))
                    )
                    .map(u => (
                      <button
                        key={u.id}
                        onClick={() => handleAddCollab(u.id)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-all group text-left border border-transparent hover:border-slate-100 dark:hover:border-slate-700"
                      >
                        <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold group-hover:bg-indigo-600 group-hover:text-white transition-all">
                          {u.fullName.charAt(0)}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">{u.fullName}</p>
                          <p className="text-[10px] text-slate-400 font-medium uppercase tracking-widest">{u.role}</p>
                        </div>
                      </button>
                    ))
                  }
                </div>
              </div>
            </div>
          </div>
        )}

        {modals}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-8 bg-slate-50 dark:bg-slate-950 min-h-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-900 dark:text-white uppercase tracking-tighter">Projects Hub</h1>
          <p className="text-slate-500 text-sm font-medium">Track collaborative campaigns and grouped work effort</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-indigo-500" size={18} />
            <input 
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search project or brand..."
              className="bg-white dark:bg-slate-900 border-2 border-transparent focus:border-indigo-500 rounded-2xl pl-10 pr-4 py-2.5 text-sm w-[240px] shadow-sm transition-all focus:w-[320px]"
            />
          </div>
          <button 
            onClick={() => setIsCreating(true)}
            className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 text-white rounded-2xl text-sm font-black uppercase tracking-widest shadow-xl shadow-indigo-600/20 hover:scale-105 active:scale-95 transition-all"
          >
            <FolderPlus size={18} />
            New Project
          </button>
        </div>
      </div>

      {/* Brand-grouped Projects List */}
      <div className="space-y-12">
        {Object.entries(groupedProjects).map(([clientId, data]) => (
          <div key={clientId} className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b-2 border-slate-200 dark:border-slate-800">
              <Folder className="text-indigo-600" size={20} fill="currentColor" />
              <h2 className="text-lg font-black text-slate-900 dark:text-white uppercase tracking-tighter">{data.name}</h2>
              <span className="bg-slate-200 dark:bg-slate-800 text-[10px] font-black px-2 py-0.5 rounded-full text-slate-500">{data.projects.length}</span>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {data.projects.map(project => (
                <div 
                  key={project.id}
                  onClick={() => setSelectedProjectId(project.id)}
                  className="bg-white dark:bg-slate-900 rounded-3xl p-5 border-2 border-transparent hover:border-indigo-500 shadow-sm hover:shadow-2xl hover:-translate-y-1 transition-all cursor-pointer group"
                >
                  <div className="flex items-start justify-between mb-6">
                    <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-all shadow-inner">
                      <LayoutGrid size={24} />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        "px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest",
                        project.status === 'active' ? "bg-green-100 text-green-600 dark:bg-green-900/40" : "bg-slate-100 text-slate-400 dark:bg-slate-800"
                      )}>
                        {project.status}
                      </div>
                      {(project.creatorId === user.id || user.role === UserRole.ADMIN) && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setProjectToDelete(project.id);
                          }}
                          className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-all"
                          title="Delete Project"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <div className="space-y-1 mb-6">
                    <h3 className="text-lg font-black text-slate-900 dark:text-white line-clamp-1 group-hover:text-indigo-600 transition-colors uppercase tracking-tighter">{project.name}</h3>
                    <div className="flex flex-col gap-0.5">
                      <p className="text-[10px] text-slate-400 font-medium">Created {format(project.createdAt, 'MMM d, yyyy')}</p>
                      <p className={cn(
                        "text-[10px] font-bold uppercase tracking-wider",
                        (Date.now() - (project.updatedAt || project.createdAt)) > 86400000 ? "text-amber-500" : "text-slate-400"
                      )}>
                        Activity: {getInactivityText(project.updatedAt || project.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t border-slate-50 dark:border-slate-800">
                    <div className="flex -space-x-2">
                       {/* Real contributors UI */}
                       {[project.creatorId, ...project.collaboratorIds].slice(0, 3).map((uid, i) => {
                         const contributor = users.find(u => u.id === uid);
                         return (
                           <div 
                             key={uid} 
                             title={contributor?.fullName || 'Unknown User'}
                             className={cn(
                               "w-7 h-7 rounded-full border-2 border-white dark:border-slate-900 flex items-center justify-center text-[8px] font-bold shadow-sm",
                               i === 0 ? "bg-indigo-600 text-white z-30" : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 z-20"
                             )}
                           >
                             {contributor?.fullName?.charAt(0) || '?'}
                           </div>
                         );
                       })}
                       {[project.creatorId, ...project.collaboratorIds].length > 3 && (
                         <div className="w-7 h-7 rounded-full border-2 border-white dark:border-slate-900 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[8px] font-bold text-slate-400 z-10">
                           +{[project.creatorId, ...project.collaboratorIds].length - 3}
                         </div>
                       )}
                    </div>
                    <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400 bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-lg">
                      <Users size={12} />
                      Collabs
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        {Object.keys(groupedProjects).length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400 border-4 border-dashed border-slate-200 dark:border-slate-800 rounded-[3rem] bg-white/50 dark:bg-slate-900/50">
            <FolderPlus size={64} className="mb-4 opacity-10" />
            <h3 className="text-xl font-bold text-slate-500">No Projects Found</h3>
            <p className="text-sm italic mb-6">Create a project to bundle work for a campaign or brand launch</p>
            <button 
              onClick={() => setIsCreating(true)}
              className="px-8 py-3 bg-indigo-600 text-white rounded-2xl text-sm font-black uppercase tracking-widest shadow-xl shadow-indigo-600/20 hover:scale-105 active:scale-95 transition-all"
            >
              Get Started
            </button>
          </div>
        )}
      </div>

      {modals}

      {/* Modal for creating project */}
      {isCreating && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm shadow-[0_0_100px_rgba(0,0,0,0.5)]">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in slide-in-from-bottom-8 duration-300">
            <div className="p-8 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-xl shadow-indigo-600/20">
                  <FolderPlus size={24} />
                </div>
                <div>
                  <h3 className="text-2xl font-black text-slate-900 dark:text-white uppercase tracking-tighter leading-none">Initialize Project</h3>
                  <p className="text-xs text-slate-400 font-bold tracking-widest uppercase mt-1">Setup campaign environment</p>
                </div>
              </div>
              <button 
                onClick={() => setIsCreating(false)}
                className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all"
              >
                <X size={24} className="text-slate-400" />
              </button>
            </div>
            
            <div className="p-8 space-y-8">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] px-2 block">Brand Collaboration</label>
                <div className="grid grid-cols-2 gap-3 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar p-1">
                  {clients.map(client => (
                    <button
                      key={client.id}
                      onClick={() => setNewProject({...newProject, clientId: client.id})}
                      className={cn(
                        "p-4 rounded-3xl text-sm font-bold transition-all border-2 flex items-center justify-center text-center",
                        newProject.clientId === client.id 
                          ? "bg-indigo-600 text-white border-transparent shadow-lg shadow-indigo-600/20" 
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white dark:hover:bg-slate-700 hover:border-slate-200 dark:hover:border-slate-600"
                      )}
                    >
                      {client.name}
                    </button>
                  ))}
                  {clients.length === 0 && (
                    <div className="col-span-2 py-8 text-center bg-slate-50 dark:bg-slate-800 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
                      <p className="text-xs text-slate-400 italic">No brands found. Create one first!</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] px-2">Project Identity</label>
                  <input 
                    type="text"
                    autoFocus
                    value={newProject.name}
                    onChange={(e) => setNewProject({...newProject, name: e.target.value})}
                    placeholder="e.g. Summer Campaign 2024"
                    className="w-full bg-slate-100 dark:bg-slate-800 border-3 border-transparent focus:border-indigo-500 rounded-[1.5rem] px-6 py-4 text-base font-bold transition-all placeholder:text-slate-300 dark:placeholder:text-slate-600 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="p-8 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-100 dark:border-slate-800 flex gap-4">
              <button 
                onClick={() => setIsCreating(false)}
                className="flex-1 py-4 text-sm font-black text-slate-500 hover:text-slate-900 transition-colors uppercase tracking-widest"
              >
                Cancel
              </button>
              <button 
                disabled={!newProject.name.trim() || !newProject.clientId}
                onClick={handleCreateProject}
                className="flex-1 bg-indigo-600 text-white py-4 rounded-[1.5rem] text-sm font-black uppercase tracking-[0.2em] shadow-2xl shadow-indigo-600/30 hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:scale-100 transition-all"
              >
                Launch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
