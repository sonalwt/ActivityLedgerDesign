import React, { useState, useMemo, useEffect } from 'react';
import { Task, Team, TaskStatus, TimeRange, UserProfile, UserRole, Client, TaskFile, Project } from '../types';
import { cn } from '../lib/utils';
import { db, OperationType, handleFirestoreError } from '../firebase';
import { doc, updateDoc, getDocs, collection, query, where, orderBy } from 'firebase/firestore';
import { 
  Search, 
  ChevronDown, 
  ChevronRight, 
  Image as ImageIcon, 
  ExternalLink, 
  Calendar, 
  Clock, 
  MessageSquare, 
  X, 
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Bell,
  RotateCcw,
  Star,
  LayoutGrid,
  Heart,
  Calendar as CalendarIcon,
  Building2,
  Play
} from 'lucide-react';
import { format, isAfter, isBefore, startOfDay, endOfDay, subDays, subYears } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import TimeRangeDropdown from './TimeRangeDropdown';

interface PortfolioProps {
  tasks: Task[];
  teams: Team[];
  users: UserProfile[];
  user: UserProfile | null;
  clients: Client[];
  projects?: Project[];
  onStatusChange: (id: string, newStatus: TaskStatus, openFileLink?: string) => void;
  onAddFeedback: (taskId: string, comment: string) => void;
  onFeedbackAction: (taskId: string, action: 'accepted' | 'resolved') => void;
  onToggleFavourite: (taskId: string) => void;
  initialTaskId?: string | null;
  onClearInitialTask?: () => void;
  filterProjectId?: string | null;
}

const VIDEO_TYPES = [
  'Motion Graphics', 'Video Editing', 'AI Video', 'AI Storyboarding', 'Reel Video', 'Production Video', 'Animation Video'
];

export default function Portfolio({ 
  tasks, 
  teams, 
  users, 
  user, 
  clients,
  projects = [],
  onStatusChange, 
  onAddFeedback, 
  onFeedbackAction, 
  onToggleFavourite,
  initialTaskId,
  onClearInitialTask,
  filterProjectId
}: PortfolioProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedDesigners, setExpandedDesigners] = useState<string[]>([]);
  const [expandedClients, setExpandedClients] = useState<string[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<'feedback' | 'changes'>('feedback');
  const [viewType, setViewType] = useState<'designer' | 'client'>('designer');

  // Handle initial task navigation
  React.useEffect(() => {
    if (initialTaskId) {
      const task = tasks.find(t => t.id === initialTaskId);
      if (task) {
        // Expand the designer who owns this task
        if (!expandedDesigners.includes(task.assigneeId)) {
          setExpandedDesigners(prev => [...prev, task.assigneeId]);
        }
        // Open the task modal
        setSelectedTaskId(initialTaskId);
        // Clear the initial task from App state
        onClearInitialTask?.();
      }
    }
  }, [initialTaskId, tasks, expandedDesigners, onClearInitialTask]);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [portfolioView, setPortfolioView] = useState<'all' | 'mine'>(user?.role === UserRole.DESIGNER ? 'mine' : 'all');
  const [isLeaderMode, setIsLeaderMode] = useState(false);
  const [designerSelectedBrand, setDesignerSelectedBrand] = useState<Record<string, string>>({});
  const [designerViewMode, setDesignerViewMode] = useState<Record<string, 'portfolio' | 'all'>>({});
  const [timeFilter, setTimeFilter] = useState<TimeRange>('Week');
  const [taskFiles, setTaskFiles] = useState<TaskFile[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: format(subDays(new Date(), 7), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  // Fetch task files when a task is selected
  useEffect(() => {
    if (!selectedTaskId) {
      setTaskFiles([]);
      setActiveImageIndex(0);
      return;
    }

    const fetchFiles = async () => {
      setLoadingFiles(true);
      try {
        const filesSnap = await getDocs(
          query(collection(db, 'tasks', selectedTaskId, 'files'), orderBy('uploadedAt', 'desc'))
        );
        const files = filesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TaskFile));
        setTaskFiles(files);
        setActiveImageIndex(0);
      } catch (err) {
        console.error('Error fetching task files:', err);
      } finally {
        setLoadingFiles(false);
      }
    };

    fetchFiles();
  }, [selectedTaskId]);

  const selectedTask = useMemo(() => 
    tasks.find(t => t.id === selectedTaskId) || null
  , [tasks, selectedTaskId]);

  const taskImages = useMemo(() => taskFiles.filter(f => f.fileType === 'image'), [taskFiles]);
  const taskLinks = useMemo(() => taskFiles.filter(f => f.fileType === 'link'), [taskFiles]);
  const taskPdfs = useMemo(() => taskFiles.filter(f => f.fileType === 'pdf'), [taskFiles]);

  const isAdmin = user?.role === UserRole.ADMIN;
  const isTeamLeader = user?.role === UserRole.TEAM_LEADER;
  const isDesigner = user?.role === UserRole.DESIGNER;

  const designers = useMemo(() => {
    if (portfolioView === 'mine') return users.filter(u => u.id === user?.id);
    if (isAdmin) return users;
    if (isTeamLeader) return users.filter(u => u.teamId === user?.teamId);
    return users.filter(u => u.id === user?.id);
  }, [users, user, isAdmin, isTeamLeader, portfolioView]);

  const filteredTasks = useMemo(() => {
    let filtered = [...tasks];

    // Role-based filtering
    if (isTeamLeader && portfolioView === 'all') {
      filtered = filtered.filter(t => t.teamId === user?.teamId || t.assigneeId === user?.id || t.creatorId === user?.id);
    } else if (portfolioView === 'mine') {
      filtered = filtered.filter(t => 
        t.assigneeId === user?.id || 
        t.creatorId === user?.id || 
        t.collaboratorIds?.includes(user?.id || '')
      );
    }

    // Apply Time Filter
    const today = new Date();
    if (timeFilter === 'Custom') {
      const start = startOfDay(new Date(customRange.start));
      const end = endOfDay(new Date(customRange.end));
      filtered = filtered.filter(t => isAfter(t.createdAt, start) && isBefore(t.createdAt, end));
    } else {
      let startDate: Date;
      switch (timeFilter) {
        case 'Day': startDate = subDays(today, 1); break;
        case 'Week': startDate = subDays(today, 7); break;
        case 'Month': startDate = subDays(today, 30); break;
        case 'Year': startDate = subYears(today, 1); break;
        default: startDate = new Date(0);
      }
      filtered = filtered.filter(t => isAfter(t.createdAt, startDate));
    }

    // Apply Search Filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(t => {
        const clientName = clients.find(c => c.id === t.clientId)?.name || '';
        const designer = users.find(u => u.id === t.assigneeId);
        const designerName = designer?.fullName || designer?.email || '';
        const projectName = projects.find(p => p.id === t.projectId)?.name || '';
        return clientName.toLowerCase().includes(query) ||
               designerName.toLowerCase().includes(query) ||
               projectName.toLowerCase().includes(query) ||
               (t.projectDescription || '').toLowerCase().includes(query) ||
               (t.creativeId || '').toLowerCase().includes(query);
      });
    }

    if (filterProjectId) {
      filtered = filtered.filter(t => t.projectId === filterProjectId);
    }

    return filtered;
  }, [tasks, timeFilter, customRange, searchQuery, clients, users, isTeamLeader, user, portfolioView, filterProjectId, projects]);

  const groupedByCreative = useMemo(() => {
    const groups: Record<string, Task[]> = {};
    filteredTasks.forEach(task => {
      // Use creativeId as key, or fallback to id for distinct items
      const cid = task.creativeId || task.id;
      if (!groups[cid]) groups[cid] = [];
      groups[cid].push(task);
    });
    
    // Sort each group by date descending (latest first)
    Object.keys(groups).forEach(cid => {
      groups[cid].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    });
    
    return groups;
  }, [filteredTasks]);

  const displayTasks = useMemo(() => {
    // For each creative version group, only show the latest image in the portfolio
    return Object.values(groupedByCreative).map(group => group[0]);
  }, [groupedByCreative]);

  const toggleDesigner = (designer: string) => {
    setExpandedDesigners(prev => 
      prev.includes(designer) 
        ? prev.filter(d => d !== designer) 
        : [...prev, designer]
    );
  };

  const toggleClient = (client: string) => {
    setExpandedClients(prev => 
      prev.includes(client) 
        ? prev.filter(c => c !== client) 
        : [...prev, client]
    );
  };

  const filteredDesigners = useMemo(() => {
    return (portfolioView === 'mine' ? users.filter(u => u.id === user?.id) : designers).filter(designer => {
      return filteredTasks.some(t => t.assigneeId === designer.id);
    });
  }, [designers, filteredTasks, portfolioView, users, user]);

  const groupedDesigners = useMemo<Record<string, UserProfile[]>>(() => {
    if (!isAdmin || portfolioView === 'mine') return { 'All': filteredDesigners };
    
    const groups: Record<string, UserProfile[]> = {};
    filteredDesigners.forEach(designer => {
      const team = teams.find(t => t.id === designer.teamId);
      const teamName = team?.name || 'No Team';
      if (!groups[teamName]) groups[teamName] = [];
      groups[teamName].push(designer);
    });
    return groups;
  }, [filteredDesigners, teams, isAdmin, portfolioView]);

  const groupedClients = useMemo(() => {
    const groups: Record<string, Task[]> = {};
    filteredTasks.forEach(task => {
      if (!groups[task.clientId]) groups[task.clientId] = [];
      groups[task.clientId].push(task);
    });
    return groups;
  }, [filteredTasks]);

  const calculateDuration = (task: Task, type: 'work' | 'break') => {
    const aggregatedSeconds = type === 'work' ? (task.totalWorkSeconds || 0) : (task.totalBreakSeconds || 0);
    let currentSessionSeconds = 0;

    // If there's an active entry of the requested type, add the time since it started
    if (task.activeEntryId && task.status === (type === 'work' ? 'Started' : 'Break')) {
      // For simplicity in the UI, we'll use the aggregated for now as it's updated on status change.
    }
    
    const totalSeconds = aggregatedSeconds + currentSessionSeconds;
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleAddFeedback = () => {
    if (!selectedTask || !feedbackComment.trim()) return;

    onAddFeedback(selectedTask.id, feedbackComment);
    setFeedbackComment('');
  };

  const handleFeedbackActionLocal = (taskId: string, action: 'accepted' | 'resolved') => {
    onFeedbackAction(taskId, action);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Creative Portfolios</h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm">Browse designer work by brand and project</p>
        </div>
        
        <div className="flex items-center gap-4">
          {(isAdmin || isTeamLeader) && (
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  onClick={() => setPortfolioView('mine')}
                  className={cn(
                    "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                    portfolioView === 'mine' 
                      ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                  )}
                >
                  My Portfolio
                </button>
                <button
                  onClick={() => setPortfolioView('all')}
                  className={cn(
                    "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                    portfolioView === 'all' 
                      ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                      : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                  )}
                >
                  {isAdmin ? 'All Portfolios' : 'Team Portfolios'}
                </button>
              </div>

              {portfolioView === 'all' && (
                <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                  <button
                    onClick={() => setViewType('designer')}
                    className={cn(
                      "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                      viewType === 'designer' 
                        ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                        : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                    )}
                  >
                    By Designer
                  </button>
                  <button
                    onClick={() => setViewType('client')}
                    className={cn(
                      "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                      viewType === 'client' 
                        ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                        : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                    )}
                  >
                    By Client
                  </button>
                </div>
              )}
            </div>
          )}

          {timeFilter === 'Custom' && (
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 shadow-sm animate-in fade-in slide-in-from-right-2">
              <input 
                type="date" 
                value={customRange.start}
                onChange={(e) => setCustomRange(prev => ({ ...prev, start: e.target.value }))}
                className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
              <span className="text-slate-400">-</span>
              <input 
                type="date" 
                value={customRange.end}
                onChange={(e) => setCustomRange(prev => ({ ...prev, end: e.target.value }))}
                className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
            </div>
          )}
          <TimeRangeDropdown value={timeFilter} onChange={setTimeFilter} />
          {(isAdmin || isTeamLeader) && (
            <button 
              onClick={() => {
                const newMode = !isLeaderMode;
                setIsLeaderMode(newMode);
                if (newMode) {
                  const updatedModes = { ...designerViewMode };
                  designers.forEach(d => {
                    updatedModes[d.id] = 'all';
                  });
                  setDesignerViewMode(updatedModes);
                }
              }}
              className={cn(
                "px-4 py-2 rounded-xl text-xs font-bold transition-all border",
                isLeaderMode 
                  ? "bg-indigo-600 text-white border-indigo-600 shadow-lg shadow-indigo-200 dark:shadow-none" 
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-indigo-500"
              )}
            >
              {isLeaderMode ? 'Leader Mode: ON' : 'Switch to Leader Mode'}
            </button>
          )}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Search designers, clients, or projects..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm w-full md:w-80 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all shadow-sm"
            />
          </div>
        </div>
      </div>

      <div className="space-y-8">
        {portfolioView === 'all' && viewType === 'client' ? (
          <div className="space-y-6">
            {Object.keys(groupedClients).length > 0 ? (
              (Object.entries(groupedClients) as [string, Task[]][]).map(([clientId, clientTasks]) => {
                const client = clients.find(c => c.id === clientId);
                const isExpanded = expandedClients.includes(clientId);
                
                return (
                  <div key={clientId} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
                    <button
                      onClick={() => toggleClient(clientId)}
                      className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                          <Building2 size={24} />
                        </div>
                        <div className="text-left">
                          <h3 className="font-bold text-slate-900 dark:text-white">{client?.name || 'Unknown Client'}</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{clientTasks.length} Work Items</p>
                        </div>
                      </div>
                      {isExpanded ? <ChevronDown size={20} className="text-slate-400" /> : <ChevronRight size={20} className="text-slate-400" />}
                    </button>

                    {isExpanded && (
                      <div className="p-8 border-t border-slate-100 dark:border-slate-800 animate-in fade-in slide-in-from-top-2 duration-300">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                          {displayTasks.filter(t => t.clientId === clientId).map(task => {
                            const versions = groupedByCreative[task.creativeId || task.id] || [];
                            const hasChanges = versions.length > 1;
                            
                            return (
                              <div 
                                key={task.id} 
                                onClick={() => setSelectedTaskId(task.id)}
                                className="group cursor-pointer space-y-3"
                              >
                                <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 rounded-xl relative">
                                  {task.imageUrl ? (
                                    <img 
                                      src={task.imageUrl} 
                                      alt={task.projectDescription} 
                                      className="w-full h-full object-cover transition-all duration-500 group-hover:scale-105"
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-indigo-50/50 dark:bg-indigo-900/10">
                                      <ImageIcon size={24} className="text-indigo-400 mb-2 opacity-50" />
                                      <span className="text-[10px] text-slate-400 font-medium">Visual Not Available</span>
                                    </div>
                                  )}
                                  <div className="absolute inset-0 bg-black/5 group-hover:bg-transparent transition-colors" />
                                  <div className="absolute bottom-3 left-3 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <span className="px-2 py-0.5 bg-black/60 backdrop-blur-md text-white text-[9px] font-bold rounded-md uppercase tracking-wider">
                                      {task.creativeType}
                                    </span>
                                    {hasChanges && (
                                      <span className="px-2 py-0.5 bg-indigo-600/80 backdrop-blur-md text-white text-[9px] font-bold rounded-md uppercase tracking-wider flex items-center gap-1">
                                        <RotateCcw size={8} />
                                        Changes ({versions.length - 1})
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <div className="flex justify-between items-start gap-2">
                                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                                      {task.projectDescription}
                                    </h4>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleFavourite(task.id);
                                      }}
                                      className={cn(
                                        "shrink-0 p-1 rounded-full transition-all",
                                        task.isFavourite ? "text-amber-500" : "text-slate-300 hover:text-amber-500"
                                      )}
                                    >
                                      <Star size={12} fill={task.isFavourite ? "currentColor" : "none"} />
                                    </button>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <div className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-[8px] font-bold text-slate-500">
                                      {(users.find(u => u.id === task.assigneeId)?.fullName || 'U').charAt(0)}
                                    </div>
                                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                                      {users.find(u => u.id === task.assigneeId)?.fullName || 'Unknown Designer'}
                                    </p>
                                    <span className="text-slate-300 dark:text-slate-700">•</span>
                                    <p className="text-[10px] text-slate-400 font-mono">
                                      {format(task.createdAt, 'MMM d')}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="flex flex-col items-center justify-center py-20 bg-slate-50 dark:bg-slate-900/50 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-4">
                  <ImageIcon size={32} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">No Client Items Found</h3>
                <p className="text-slate-500 dark:text-slate-400 max-w-xs text-center mt-1">
                  Try adjusting your filters to see more results.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div>
            {Object.keys(groupedDesigners).length > 0 ? (
              (Object.entries(groupedDesigners) as [string, UserProfile[]][]).map(([teamName, teamDesigners]) => (
                <div key={teamName} className="space-y-4 mb-8">
                  {isAdmin && (
                    <div className="flex items-center gap-3 px-2">
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                      <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.3em] whitespace-nowrap">
                        Team: {teamName}
                      </span>
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    </div>
                  )}
                  <div className="space-y-4">
                    {teamDesigners.map(designer => {
                      const designerTasks = filteredTasks.filter(t => t.assigneeId === designer.id);
                      const isExpanded = expandedDesigners.includes(designer.id);
                      const designerName = designer.fullName || designer.email;
                      
                      return (
                        <div key={designer.id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm transition-all">
                          <button
                            onClick={() => toggleDesigner(designer.id)}
                            className="w-full flex items-center justify-between p-5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-4">
                              <div className="w-12 h-12 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-lg">
                                {designerName.charAt(0)}
                              </div>
                              <div className="text-left">
                                <h3 className="font-bold text-slate-900 dark:text-white">{designerName}</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">{designerTasks.length} Portfolio Items</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              {!isAdmin && designerTasks.some(t => t.feedback?.status === 'pending') && (
                                <span className="flex items-center gap-1 bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-2 py-1 rounded-full text-[10px] font-bold animate-pulse">
                                  <Bell size={10} />
                                  New Changes
                                </span>
                              )}
                              {isExpanded ? <ChevronDown size={20} className="text-slate-400" /> : <ChevronRight size={20} className="text-slate-400" />}
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="p-0 border-t border-slate-100 dark:border-slate-800 flex flex-col md:flex-row min-h-[500px] animate-in fade-in slide-in-from-top-2 duration-300">
                              {/* Portfolio Sidebar */}
                              <div className="w-full md:w-64 border-r border-slate-100 dark:border-slate-800 p-6 space-y-8 bg-slate-50/30 dark:bg-slate-900/30">
                                <div className="space-y-6">
                                  <div>
                                    <h4 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-4">View</h4>
                                    <div className="space-y-1">
                                      {(isAdmin || isTeamLeader || designer.id === user?.id) && (
                                        <button
                                          onClick={() => {
                                            setDesignerViewMode(prev => ({ ...prev, [designer.id]: 'portfolio' }));
                                            setDesignerSelectedBrand(prev => ({ ...prev, [designer.id]: '' }));
                                          }}
                                          className={cn(
                                            "w-full text-left px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2",
                                            !isLeaderMode && (designerViewMode[designer.id] || 'portfolio') === 'portfolio'
                                              ? "bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-sm ring-1 ring-slate-200 dark:ring-slate-700"
                                              : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                          )}
                                        >
                                          <Star size={14} fill={!isLeaderMode && (designerViewMode[designer.id] || 'portfolio') === 'portfolio' ? "currentColor" : "none"} />
                                          {designer.id === user?.id ? 'Your Portfolio' : 'Designer Portfolio'}
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          setDesignerViewMode(prev => ({ ...prev, [designer.id]: 'all' }));
                                          setDesignerSelectedBrand(prev => ({ ...prev, [designer.id]: '' }));
                                        }}
                                        className={cn(
                                          "w-full text-left px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2",
                                          isLeaderMode || designerViewMode[designer.id] === 'all'
                                            ? "bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-sm ring-1 ring-slate-200 dark:ring-slate-700"
                                            : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                        )}
                                      >
                                        <LayoutGrid size={14} />
                                        All Work
                                      </button>
                                    </div>
                                  </div>

                                  <div>
                                    <h4 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-4">Brands</h4>
                                    <div className="space-y-1">
                                      <button
                                        onClick={() => setDesignerSelectedBrand(prev => ({ ...prev, [designer.id]: '' }))}
                                        className={cn(
                                          "w-full text-left px-3 py-2 rounded-lg text-sm transition-all",
                                          !designerSelectedBrand[designer.id]
                                            ? "bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-sm ring-1 ring-slate-200 dark:ring-slate-700"
                                            : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                        )}
                                      >
                                        All Projects
                                      </button>
                                      {Array.from(new Set(
                                        designerTasks
                                          .filter(t => isLeaderMode || (designerViewMode[designer.id] || 'portfolio') === 'all' || t.isFavourite)
                                          .map(t => t.clientId)
                                      )).sort().map(clientId => {
                                        const clientName = clients.find(c => c.id === clientId)?.name || 'Unknown Client';
                                        return (
                                          <button
                                            key={clientId}
                                            onClick={() => setDesignerSelectedBrand(prev => ({ ...prev, [designer.id]: clientId }))}
                                            className={cn(
                                              "w-full text-left px-3 py-2 rounded-lg text-sm transition-all",
                                              designerSelectedBrand[designer.id] === clientId
                                                ? "bg-white dark:bg-slate-800 text-indigo-600 font-bold shadow-sm ring-1 ring-slate-200 dark:ring-slate-700"
                                                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                                            )}
                                          >
                                            {clientName}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>

                                <div className="pt-8 border-t border-slate-100 dark:border-slate-800 space-y-4">
                                  <button className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] hover:text-indigo-600 transition-colors">Resume</button>
                                  <button className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] hover:text-indigo-600 transition-colors">Contact</button>
                                </div>
                              </div>

                              {/* Portfolio Grid */}
                              <div className="flex-1 p-8">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-10">
                                    {displayTasks
                                      .filter(task => {
                                        const matchesDesigner = task.assigneeId === designer.id;
                                        const matchesView = isLeaderMode || (designerViewMode[designer.id] || 'portfolio') === 'all' || task.isFavourite;
                                        const matchesBrand = !designerSelectedBrand[designer.id] || task.clientId === designerSelectedBrand[designer.id];
                                        // In portfolio mode, we strictly show only items with images
                                        if (!isLeaderMode && (designerViewMode[designer.id] || 'portfolio') === 'portfolio' && !task.imageUrl) return false;
                                        return matchesDesigner && matchesView && matchesBrand;
                                      })
                                    .map(task => {
                                      const clientName = clients.find(c => c.id === task.clientId)?.name || 'Unknown Client';
                                      const versions = groupedByCreative[task.creativeId || task.id] || [];
                                      const hasChanges = versions.length > 1;

                                      return (
                                        <div 
                                          key={task.id} 
                                          onClick={() => setSelectedTaskId(task.id)}
                                          className="group cursor-pointer space-y-4"
                                        >
                                          <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 rounded-3xl relative shadow-lg group-hover:shadow-indigo-500/10 transition-all duration-500">
                                            {task.imageUrl ? (
                                              <img 
                                                src={task.imageUrl} 
                                                alt={task.projectDescription} 
                                                className="w-full h-full object-cover transition-all duration-700 group-hover:scale-110"
                                                referrerPolicy="no-referrer"
                                              />
                                            ) : (
                                              <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-indigo-50/50 dark:bg-indigo-900/10">
                                                <ImageIcon size={24} className="text-indigo-400 mb-2 opacity-50" />
                                                <span className="text-[10px] text-slate-400 font-medium">Visual Not Available</span>
                                              </div>
                                            )}
                                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition-opacity" />
                                            
                                            <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-all translate-y-[-10px] group-hover:translate-y-0 duration-300">
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  onToggleFavourite(task.id);
                                                }}
                                                className={cn(
                                                  "p-2 rounded-xl backdrop-blur-md transition-all shadow-xl",
                                                  task.isFavourite 
                                                    ? "bg-amber-500 text-white" 
                                                    : "bg-white/20 text-white hover:bg-white/40"
                                                )}
                                              >
                                                <Star size={16} fill={task.isFavourite ? "currentColor" : "none"} />
                                              </button>
                                            </div>

                                            <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end">
                                              <div className="space-y-2">
                                                <div className="flex gap-2">
                                                  <span className="px-2 py-1 bg-white/20 backdrop-blur-md text-white text-[9px] font-black rounded-lg uppercase tracking-widest border border-white/10">
                                                    {task.creativeType}
                                                  </span>
                                                  {hasChanges && (
                                                    <span className="px-2 py-1 bg-indigo-600/80 backdrop-blur-md text-white text-[9px] font-black rounded-lg uppercase tracking-widest flex items-center gap-1 border border-indigo-400/30">
                                                      <RotateCcw size={8} />
                                                      Updated
                                                    </span>
                                                  )}
                                                </div>
                                                <p className="text-[10px] font-bold text-white/90 uppercase tracking-widest truncate max-w-[150px]">
                                                  {clientName}
                                                </p>
                                              </div>

                                              {hasChanges && (
                                                <div className="flex -space-x-2">
                                                  {versions.slice(0, 3).map((v, i) => (
                                                    <div key={v.id} className="w-6 h-6 rounded-full border-2 border-slate-900 bg-slate-800 flex items-center justify-center text-[8px] font-bold text-slate-400">
                                                      V{versions.length - i}
                                                    </div>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                          
                                          <div className="space-y-1 px-1">
                                            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 line-clamp-1 group-hover:text-indigo-600 transition-colors">
                                              {task.projectDescription}
                                            </h4>
                                            <div className="flex items-center gap-2">
                                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">
                                                {format(task.createdAt, 'MMMM yyyy')}
                                              </p>
                                              {hasChanges && (
                                                <div className="flex items-center gap-1.5 ml-auto">
                                                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                                                  <span className="text-[10px] font-black text-indigo-500 uppercase tracking-tighter">
                                                    {versions.length} Versions
                                                  </span>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                    {displayTasks
                                      .filter(task => {
                                        const matchesDesigner = task.assigneeId === designer.id;
                                        const matchesView = isLeaderMode || (designerViewMode[designer.id] || 'portfolio') === 'all' || task.isFavourite;
                                        const matchesBrand = !designerSelectedBrand[designer.id] || task.clientId === designerSelectedBrand[designer.id];
                                        if (!isLeaderMode && (designerViewMode[designer.id] || 'portfolio') === 'portfolio' && !task.imageUrl) return false;
                                        return matchesDesigner && matchesView && matchesBrand;
                                      }).length === 0 && (
                                    <div className="col-span-full py-20 text-center space-y-4">
                                      <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mx-auto">
                                        <ImageIcon size={24} />
                                      </div>
                                      <div>
                                        <p className="text-slate-500 dark:text-slate-400 italic">No items found in this view.</p>
                                        {(designerViewMode[designer.id] || 'portfolio') === 'portfolio' && designerTasks.length > 0 && (
                                          <button 
                                            onClick={() => setDesignerViewMode(prev => ({ ...prev, [designer.id]: 'all' }))}
                                            className="mt-2 text-indigo-600 dark:text-indigo-400 font-bold hover:underline text-sm"
                                          >
                                            View All Work
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            ) : (
              <div className="flex flex-col items-center justify-center py-20 bg-slate-50 dark:bg-slate-900/50 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-800">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-4">
                  <ImageIcon size={32} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">No Portfolio Items Yet</h3>
                <p className="text-slate-500 dark:text-slate-400 max-w-xs text-center mt-1">
                  Upload images to your tasks in the Design Log to see them showcased here.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Task Detail Modal */}
      <AnimatePresence>
        {selectedTask && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 md:p-10">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedTaskId(null)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-6xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row max-h-[90vh]"
            >
              <button 
                onClick={() => setSelectedTaskId(null)}
                className="absolute top-4 right-4 z-10 p-2 bg-black/20 hover:bg-black/40 text-white rounded-full transition-colors"
              >
                <X size={20} />
              </button>

              {/* Image Section */}
              <div className="flex-1 bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center overflow-hidden min-h-[300px] relative">
                {loadingFiles ? (
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="animate-spin text-indigo-600" size={32} />
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Loading Media...</p>
                  </div>
                ) : taskImages.length > 0 ? (
                  <>
                    <div className="w-full h-full flex items-center justify-center p-4">
                      <img 
                        src={taskImages[activeImageIndex].fileUrl} 
                        alt={`${selectedTask.projectDescription} - ${activeImageIndex + 1}`} 
                        className="max-w-full max-h-full object-contain shadow-2xl rounded-lg"
                        referrerPolicy="no-referrer"
                      />
                      
                      {taskImages[activeImageIndex].dimensions && (
                        <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md text-white px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border border-white/10 flex items-center gap-2">
                          <LayoutGrid size={12} />
                          Size: {taskImages[activeImageIndex].dimensions}
                        </div>
                      )}
                    </div>

                    {taskImages.length > 1 && (
                      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 p-2 bg-black/40 backdrop-blur-md rounded-2xl border border-white/10">
                        <button 
                          onClick={() => setActiveImageIndex(prev => (prev - 1 + taskImages.length) % taskImages.length)}
                          className="p-2 text-white hover:bg-white/20 rounded-xl transition-colors"
                        >
                          <ChevronRight className="rotate-180" size={20} />
                        </button>
                        <div className="flex gap-1 px-4">
                          {taskImages.map((_, idx) => (
                            <button
                              key={idx}
                              onClick={() => setActiveImageIndex(idx)}
                              className={cn(
                                "w-2 h-2 rounded-full transition-all",
                                activeImageIndex === idx ? "bg-white w-6" : "bg-white/40 hover:bg-white/60"
                              )}
                            />
                          ))}
                        </div>
                        <button 
                          onClick={() => setActiveImageIndex(prev => (prev + 1) % taskImages.length)}
                          className="p-2 text-white hover:bg-white/20 rounded-xl transition-colors"
                        >
                          <ChevronRight size={20} />
                        </button>
                      </div>
                    )}
                  </>
                ) : selectedTask.imageUrl ? (
                  <img 
                    src={selectedTask.imageUrl} 
                    alt={selectedTask.projectDescription} 
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : selectedTask.openFileLink && VIDEO_TYPES.includes(selectedTask.creativeType) ? (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900 p-12">
                    <div className="w-20 h-20 rounded-3xl bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 mb-6 shadow-xl shadow-indigo-500/10">
                      <ExternalLink size={40} />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Video Content</h3>
                    <p className="text-slate-500 dark:text-slate-400 text-center max-w-md mb-8">
                      This creative is a video format. Click the button below to view the full video in a new tab.
                    </p>
                    <a 
                      href={selectedTask.openFileLink} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20"
                    >
                      <Play size={18} fill="currentColor" />
                      Watch Video
                    </a>
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900 p-12">
                    <div className="w-20 h-20 rounded-3xl bg-indigo-50 dark:bg-indigo-900/20 flex items-center justify-center text-indigo-500 mb-6">
                      <ImageIcon size={40} />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Visual Content Unavailable</h3>
                    <p className="text-slate-500 dark:text-slate-400 text-center max-w-md">
                      This task does not have a linked showcase image. You can still view details and feedback trail.
                    </p>
                  </div>
                )}
              </div>

              {/* Details Section */}
              <div className="w-full md:w-[400px] flex flex-col border-l border-slate-200 dark:border-slate-800 overflow-y-auto">
                <div className="p-6 space-y-6">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest">
                        {clients.find(c => c.id === selectedTask.clientId)?.name || 'Unknown Client'}
                      </span>
                      <button
                        onClick={() => onToggleFavourite(selectedTask.id)}
                        className={cn(
                          "p-2 rounded-full transition-all",
                          selectedTask.isFavourite 
                            ? "bg-amber-500 text-white shadow-lg" 
                            : "bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-amber-500"
                        )}
                      >
                        <Star size={20} fill={selectedTask.isFavourite ? "currentColor" : "none"} />
                      </button>
                    </div>
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-white">{selectedTask.projectDescription}</h2>
                    <div className="flex items-center gap-2 mt-2">
                      <span className={cn(
                        "px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider",
                        selectedTask.creativeType === 'Static' ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" :
                        selectedTask.creativeType === 'Reel' ? "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400" :
                        selectedTask.creativeType === 'Carousel' ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" :
                        selectedTask.creativeType === 'Adapt' ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400" :
                        "bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-400"
                      )}>
                        {selectedTask.creativeType}
                      </span>
                      <span className="text-xs text-slate-400 dark:text-slate-500">•</span>
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {users.find(u => u.id === selectedTask.assigneeId)?.fullName || selectedTask.designer}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-slate-400 dark:text-slate-500 mb-1">
                        <Clock size={14} />
                        <span className="text-[10px] font-bold uppercase tracking-wider">Work Time</span>
                      </div>
                      <p className="text-lg font-mono font-bold text-slate-900 dark:text-white">
                        {calculateDuration(selectedTask, 'work')}
                      </p>
                    </div>
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-slate-400 dark:text-slate-500 mb-1">
                        <Clock size={14} />
                        <span className="text-[10px] font-bold uppercase tracking-wider">Break Time</span>
                      </div>
                      <p className="text-lg font-mono font-bold text-slate-900 dark:text-white">
                        {calculateDuration(selectedTask, 'break')}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex flex-col">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">Creative ID</span>
                      <span className="text-sm font-mono text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 p-2 rounded-lg border border-slate-100 dark:border-slate-800 mt-1">
                        {selectedTask.creativeId}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-widest">Created At</span>
                      <span className="text-sm text-slate-700 dark:text-slate-300 mt-1">
                        {format(selectedTask.createdAt, 'PPPP p')}
                      </span>
                    </div>
                  </div>

                  {/* Tabbable Section (Feedback vs History) */}
                  <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-full">
                      <button 
                        onClick={() => setModalTab('feedback')}
                        className={cn(
                          "flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2",
                          modalTab === 'feedback' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        )}
                      >
                        <MessageSquare size={14} />
                        Feedback
                      </button>
                      <button 
                        onClick={() => setModalTab('changes')}
                        className={cn(
                          "flex-1 px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2",
                          modalTab === 'changes' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        )}
                      >
                        <RotateCcw size={14} />
                        Changes
                        {(groupedByCreative[selectedTask.creativeId || selectedTask.id] || []).length > 1 && (
                          <span className={cn(
                            "px-1.5 py-0.5 rounded-md text-[10px] ml-1",
                            modalTab === 'changes' ? "bg-indigo-600 text-white" : "bg-slate-200 dark:bg-slate-600"
                          )}>
                            {(groupedByCreative[selectedTask.creativeId || selectedTask.id] || []).length}
                          </span>
                        )}
                      </button>
                    </div>

                    {modalTab === 'feedback' ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                            Feedback Trail
                          </h3>
                          {selectedTask.feedback?.status === 'pending' && (
                            <span className="bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-2 py-0.5 rounded text-[10px] font-bold uppercase">Pending Change</span>
                          )}
                        </div>

                    <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                      {selectedTask.feedbackTrail && selectedTask.feedbackTrail.length > 0 ? (
                        selectedTask.feedbackTrail.sort((a, b) => b.createdAt - a.createdAt).map((entry) => (
                          <div 
                            key={entry.id}
                            className={cn(
                              "p-4 rounded-2xl border space-y-2 transition-all",
                              entry.status === 'pending' ? "bg-red-50 dark:bg-red-900/10 border-red-100 dark:border-red-900/20" :
                              entry.status === 'accepted' ? "bg-indigo-50 dark:bg-indigo-900/10 border-indigo-100 dark:border-indigo-900/20" :
                              "bg-green-50 dark:bg-green-900/10 border-green-100 dark:border-green-900/20"
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                  {entry.fromUserName}
                                </p>
                                <p className="text-sm text-slate-700 dark:text-slate-300 italic">
                                  "{entry.comment}"
                                </p>
                              </div>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {format(entry.createdAt, 'MMM d, HH:mm')}
                              </span>
                            </div>
                            
                            <div className="flex items-center justify-between pt-1">
                              <span className={cn(
                                "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-tighter",
                                entry.status === 'pending' ? "bg-red-200 text-red-700 dark:bg-red-900/40 dark:text-red-300" :
                                entry.status === 'accepted' ? "bg-indigo-200 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300" :
                                "bg-green-200 text-green-700 dark:bg-green-900/40 dark:text-green-300"
                              )}>
                                {entry.status}
                              </span>
                            </div>
                          </div>
                        ))
                      ) : selectedTask.feedback ? (
                        <div className={cn(
                          "p-4 rounded-2xl border space-y-3",
                          selectedTask.feedback.status === 'pending' ? "bg-red-50 dark:bg-red-900/10 border-red-100 dark:border-red-900/20" :
                          selectedTask.feedback.status === 'accepted' ? "bg-indigo-50 dark:bg-indigo-900/10 border-indigo-100 dark:border-indigo-900/20" :
                          "bg-green-50 dark:bg-green-900/10 border-green-100 dark:border-green-900/20"
                        )}>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm text-slate-700 dark:text-slate-300 italic">
                              "{selectedTask.feedback.comment}"
                            </p>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {format(selectedTask.feedback.createdAt, 'HH:mm')}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="text-center py-8 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                          <p className="text-slate-400 text-sm italic">No feedback provided yet.</p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                            Creative Versions
                          </h3>
                        </div>

                        <div className="space-y-3 max-h-[350px] overflow-y-auto pr-2 custom-scrollbar">
                          {(groupedByCreative[selectedTask.creativeId || selectedTask.id] || []).map((v, i, arr) => (
                            <button
                              key={v.id}
                              onClick={() => setSelectedTaskId(v.id)}
                              className={cn(
                                "w-full flex items-center gap-3 p-3 rounded-2xl border transition-all text-left group/version",
                                v.id === selectedTask.id 
                                  ? "bg-indigo-50 dark:bg-indigo-900/10 border-indigo-200 dark:border-indigo-800 shadow-sm" 
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:border-slate-200 hover:shadow-md"
                              )}
                            >
                              <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex-shrink-0 shadow-inner">
                                 {v.imageUrl ? (
                                   <img src={v.imageUrl} className="w-full h-full object-cover transition-transform group-hover/version:scale-110" referrerPolicy="no-referrer" />
                                 ) : (
                                   <div className="w-full h-full flex items-center justify-center text-slate-300">
                                     <ImageIcon size={20} />
                                   </div>
                                 )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate flex items-center gap-2">
                                    V{arr.length - i}
                                    {v.newChange === 'Change' && (
                                       <span className={cn(
                                         "text-[9px] px-1.5 py-0.5 rounded font-black",
                                         v.changeType === 'Client' ? "bg-amber-100 text-amber-700" : "bg-indigo-100 text-indigo-700"
                                       )}>
                                         {v.changeType || 'Change'}
                                       </span>
                                    )}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-400">
                                    {format(v.createdAt, 'MMM d')}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 truncate mt-1">
                                  {v.projectDescription}
                                </p>
                              </div>
                              <ChevronRight size={14} className={cn(
                                "transition-transform",
                                v.id === selectedTask.id ? "translate-x-0 opacity-100" : "translate-x-[-4px] opacity-0 group-hover/version:translate-x-0 group-hover/version:opacity-40"
                              )} />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-6 bg-slate-50 dark:bg-slate-900/50 space-y-4">
                    {modalTab === 'feedback' && selectedTask.feedback?.status === 'pending' && !isLeaderMode && (
                      <div className="flex items-center gap-2 pt-2">
                        <button 
                          onClick={() => handleFeedbackActionLocal(selectedTask.id, 'accepted')}
                          className="flex-1 bg-indigo-600 text-white py-2.5 rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200 dark:shadow-none flex items-center justify-center gap-2"
                        >
                          <RotateCcw size={14} />
                          Accept Changes
                        </button>
                        <button 
                          onClick={() => handleFeedbackActionLocal(selectedTask.id, 'resolved')}
                          className="flex-1 bg-green-600 text-white py-2.5 rounded-xl text-xs font-bold hover:bg-green-700 transition-all shadow-lg shadow-green-200 dark:shadow-none flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 size={14} />
                          Mark Resolved
                        </button>
                      </div>
                    )}

                    {isLeaderMode && modalTab === 'feedback' && (
                      <div className="space-y-2 pt-2">
                        <textarea 
                          placeholder="Add a comment for changes..."
                          value={feedbackComment}
                          onChange={(e) => setFeedbackComment(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all min-h-[80px] dark:text-white"
                        />
                        <button 
                          onClick={handleAddFeedback}
                          disabled={!feedbackComment.trim()}
                          className="w-full bg-indigo-600 text-white py-2.5 rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Send size={16} />
                          Send Feedback
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
