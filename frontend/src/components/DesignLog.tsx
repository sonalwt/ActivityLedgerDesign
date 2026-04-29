import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Play, Pause, Check, RotateCcw, Save, Copy, Calendar as CalendarIcon, Image as ImageIcon, Upload, X, Bell, CheckCircle2, Star, Loader2, Shield, Search, UserPlus, Users, Link as LinkIcon, FileText, ChevronDown, ChevronUp, History, AlertCircle, LayoutGrid, ChevronRight, Building2, Send } from 'lucide-react';
import { Task, TaskStatus, CreativeType, NewChange, Team, Client, TimeRange, UserProfile, UserRole, TaskCollaborator, TaskFile, CollaborationReason, ChangeType, Project } from '../types';
import { cn } from '../lib/utils';
import { format, isAfter, isBefore, startOfDay, endOfDay, subDays } from 'date-fns';
import TimeRangeDropdown from './TimeRangeDropdown';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, addDoc, updateDoc, doc, deleteDoc, serverTimestamp, getDoc, arrayUnion, query, where, getDocs, arrayRemove, deleteField } from 'firebase/firestore';
import ConfirmationModal from './ConfirmationModal';
import AddCollaboratorModal from './AddCollaboratorModal';
import AdvancedFileUpload from './AdvancedFileUpload';
import StatusLinkModal from './StatusLinkModal';

interface DesignLogProps {
  tasks: Task[];
  setTasks: React.Dispatch<React.SetStateAction<Task[]>>;
  teams: Team[];
  clients: Client[];
  projects?: Project[];
  onStatusChange: (id: string, newStatus: TaskStatus, openFileLink?: string) => void;
  onFeedbackAction: (taskId: string, action: 'accepted' | 'resolved') => void;
  onToggleFavourite: (taskId: string) => void;
  onImageClick: (taskId: string) => void;
  user: UserProfile;
  users: UserProfile[];
  viewingDesignerId?: string | null;
  onClearViewingDesigner?: () => void;
  onAddFeedback?: (taskId: string, comment: string) => void;
  highlightTaskId?: string | null;
  onClearHighlightTask?: () => void;
  filterProjectId?: string | null;
}

const VIDEO_TYPES: CreativeType[] = [
  'Motion Graphics', 'Video Editing', 'AI Video', 'AI Storyboarding', 'Reel Video', 'Production Video', 'Animation Video'
];

export default function DesignLog({ 
  tasks, 
  teams, 
  clients, 
  projects = [],
  onStatusChange, 
  onAddFeedback,
  onFeedbackAction, 
  onToggleFavourite,
  onImageClick,
  user,
  users,
  viewingDesignerId,
  onClearViewingDesigner,
  highlightTaskId,
  onClearHighlightTask,
  filterProjectId
}: DesignLogProps) {
  const [filter, setFilter] = useState<TaskStatus | 'All'>('All');
  const [workView, setWorkView] = useState<'all' | 'mine'>(user.role === UserRole.DESIGNER ? 'mine' : 'all');
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [viewingFeedback, setViewingFeedback] = useState<Task | null>(null);
  const [feedbackInput, setFeedbackInput] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [uploadingTaskId, setUploadingTaskId] = useState<string | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ isOpen: boolean; taskId: string | null; title: string; message: string }>({
    isOpen: false,
    taskId: null,
    title: '',
    message: ''
  });
  const [alertModal, setAlertModal] = useState<{ isOpen: boolean; title: string; message: string }>({
    isOpen: false,
    title: '',
    message: ''
  });
  
  const [timeFilter, setTimeFilter] = useState<TimeRange>('Week');
  const [creativeSearch, setCreativeSearch] = useState<string>('');
  const [isCreativeDropdownOpen, setIsCreativeDropdownOpen] = useState<string | null>(null);
  const [changeTypeModal, setChangeTypeModal] = useState<{
    isOpen: boolean;
    taskId: string;
    pendingUpdates?: Partial<Task>;
  }>({ isOpen: false, taskId: '' });
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: format(subDays(new Date(), 7), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  // Admin specific filters
  const [teamFilter, setTeamFilter] = useState<string>('All');
  const [designerFilter, setDesignerFilter] = useState<string>('All');
  const [clientFilter, setClientFilter] = useState<string>('All');
  const [newChangeFilter, setNewChangeFilter] = useState<NewChange | 'All'>('All');
  const [creativeTypeFilter, setCreativeTypeFilter] = useState<CreativeType | 'All'>('All');
  const [searchFilter, setSearchFilter] = useState('');
  
  const [collaboratorTask, setCollaboratorTask] = useState<Task | null>(null);
  const [uploadTask, setUploadTask] = useState<Task | null>(null);
  const [taskFiles, setTaskFiles] = useState<Record<string, TaskFile[]>>({});
  const [taskCollaborators, setTaskCollaborators] = useState<Record<string, TaskCollaborator[]>>({});
  const [expandedSummary, setExpandedSummary] = useState<string | null>(null);
  const [statusLinkModal, setStatusLinkModal] = useState<{
    isOpen: boolean;
    taskId: string;
    status: TaskStatus;
  }>({ isOpen: false, taskId: '', status: 'Continue Later' });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // Fetch details for tasks with collaborators/files to ensure UI is accurate
    tasks.forEach(task => {
      if ((task.collaboratorIds && task.collaboratorIds.length > 0) || task.fileCount) {
        if (!taskCollaborators[task.id]) {
          fetchTaskDetails(task.id);
        }
      }
    });
  }, [tasks]);

  const viewingUser = useMemo(() => {
    if (!viewingDesignerId) return null;
    return users.find(u => u.id === viewingDesignerId);
  }, [viewingDesignerId, users]);

  const handleTagAlong = async (task: Task) => {
    if (!user || !viewingUser) return;
    
    setLoading(task.id);
    try {
      const now = Date.now();
      const taskRef = doc(db, 'tasks', task.id);
      
      // 1. Update task with new assignee and team
      const updates: any = {
        assigneeId: user.id,
        teamId: user.teamId,
        taggedDesignerIds: Array.from(new Set([...(task.taggedDesignerIds || []), task.assigneeId, user.id])),
        status: 'Started',
        activeEntryStartTime: serverTimestamp(),
        notifiedOneHour: false // Reset notification for new designer
      };

      // 2. Close previous active entry if any
      if (task.activeEntryId) {
        const entryRef = doc(db, 'tasks', task.id, 'time_entries', task.activeEntryId);
        const entrySnap = await getDoc(entryRef);
        if (entrySnap.exists()) {
          const entryData = entrySnap.data();
          const startTime = entryData.startTime.toMillis ? entryData.startTime.toMillis() : entryData.startTime;
          const duration = Math.max(0, Math.floor((now - startTime) / 1000));
          
          await updateDoc(entryRef, {
            endTime: serverTimestamp(),
            durationSeconds: duration
          });

          if (entryData.type === 'work') {
            updates.totalWorkSeconds = (task.totalWorkSeconds || 0) + duration;
          } else {
            updates.totalBreakSeconds = (task.totalBreakSeconds || 0) + duration;
          }
        }
      }

      // 3. Create new time entry for the tagging designer
      const newEntryRef = await addDoc(collection(db, 'tasks', task.id, 'time_entries'), {
        userId: user.id,
        type: 'work',
        startTime: serverTimestamp(),
        taskId: task.id
      });
      updates.activeEntryId = newEntryRef.id;

      await updateDoc(taskRef, updates);
      
      // 4. Clear viewing state and go back to my log
      if (onClearViewingDesigner) onClearViewingDesigner();
      
      setAlertModal({
        isOpen: true,
        title: 'Tagged Along!',
        message: `You have successfully tagged along with ${viewingUser.fullName}'s task. It is now in your design log.`
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${task.id}`);
    } finally {
      setLoading(null);
    }
  };

  const generateCreativeId = (task: Partial<Task>) => {
    const date = new Date(task.createdAt || Date.now());
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    
    const team = teams.find(t => t.id === task.teamId);
    const client = clients.find(c => c.id === task.clientId);
    
    if (!task.teamId || !task.assigneeId || !task.clientId || !task.projectDescription) return '';
    
    return `${dd}/${mm}_${client?.name || 'CLIENT'}_${task.projectDescription}_${task.creativeType}`;
  };

  const addTask = async () => {
    setLoading('adding');
    try {
      const newTask: Partial<Task> = {
        creatorId: user.id,
        assigneeId: (user.role === UserRole.DESIGNER || user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER) ? user.id : '',
        teamId: user.teamId || '',
        clientId: filterProjectId ? (projects.find(p => p.id === filterProjectId)?.clientId || '') : '',
        projectId: filterProjectId || '',
        newChange: 'New',
        projectDescription: '',
        creativeType: 'Static',
        creativeId: '',
        status: 'Not Started',
        createdAt: Date.now(),
        isFavourite: false,
        timeLogs: []
      };
      await addDoc(collection(db, 'tasks'), newTask);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'tasks');
    } finally {
      setLoading(null);
    }
  };

  const updateTask = async (id: string, updates: Partial<Task>, isPrivileged = false) => {
    try {
      const task = tasks.find(t => t.id === id);
      if (!task) return;

      // When switching to 'Change', show modal for 'changeType' unless privileged
      if (updates.newChange === 'Change' && task.newChange !== 'Change' && !isPrivileged && user.role === UserRole.DESIGNER) {
        setChangeTypeModal({
          isOpen: true,
          taskId: id,
          pendingUpdates: updates
        });
        return; // Modal will handle the final update call
      }

      const updatedTask = { ...task, ...updates };

      // If assigning a new designer who is already a collaborator, remove them from collaborators
      if (updates.assigneeId && updates.assigneeId !== task.assigneeId) {
        if (task.collaboratorIds?.includes(updates.assigneeId)) {
          const newCollabIds = (task.collaboratorIds || []).filter(cid => cid !== updates.assigneeId);
          updates.collaboratorIds = newCollabIds;
          
          // Cleanup summary and subcollection
          const summaryKey = `collaborationSummary.${updates.assigneeId}`;
          (updates as any)[summaryKey] = deleteField();
          
          const collabSnap = await getDocs(query(collection(db, 'tasks', id, 'collaborators'), where('designerId', '==', updates.assigneeId)));
          for (const d of collabSnap.docs) {
            await deleteDoc(d.ref);
          }
        }
      }
      
      if (updates.newChange === 'Change') {
        updatedTask.creativeId = '';
      } else if (updates.creativeId && task.newChange === 'Change') {
        // If selecting a creative ID for a "Change" task, 
        // find the original "New" task to sync details and prevent data loss
        const originalTask = tasks.find(t => t.creativeId === updates.creativeId && t.newChange === 'New');
        if (originalTask) {
          updates.projectDescription = originalTask.projectDescription;
          updates.creativeType = originalTask.creativeType;
          updatedTask.projectDescription = originalTask.projectDescription;
          updatedTask.creativeType = originalTask.creativeType;
        }
      } else if (updatedTask.newChange === 'New' || (!updates.newChange && task.newChange === 'New')) {
        // Only regenerate if relevant fields changed or if ID is missing
        const relevantFields = ['teamId', 'clientId', 'projectDescription', 'creativeType', 'newChange'];
        const hasRelevantUpdate = Object.keys(updates).some(key => relevantFields.includes(key));
        
        if (hasRelevantUpdate || !task.creativeId) {
          updatedTask.creativeId = generateCreativeId(updatedTask);
        } else {
          updatedTask.creativeId = task.creativeId;
        }
      }

      await updateDoc(doc(db, 'tasks', id), {
        ...updates,
        creativeId: updatedTask.creativeId
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${id}`);
    }
  };

  const handleConfirmChangeType = async (changeType: ChangeType) => {
    const { taskId, pendingUpdates } = changeTypeModal;
    if (!taskId) return;
    
    setChangeTypeModal({ isOpen: false, taskId: '' });
    await updateTask(taskId, { ...pendingUpdates, changeType }, true);
  };

  const deleteTask = async (id: string) => {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    
    const isCompleted = task.status === 'Completed' || task.status === 'Resolved';
    const isNotStarted = task.status === 'Not Started';
    const isWithin48Hours = task.imageUploadedAt && (Date.now() - task.imageUploadedAt < 48 * 60 * 60 * 1000);

    if (user.role !== 'Admin') {
      if (!isCompleted && !isNotStarted) {
        setAlertModal({
          isOpen: true,
          title: 'Cannot Delete Task',
          message: 'Tasks can only be deleted if they are "Not Started" or "Completed".'
        });
        return;
      }

      if (isCompleted && user.role === 'Designer' && !isWithin48Hours) {
        setAlertModal({
          isOpen: true,
          title: 'Permission Denied',
          message: 'Designers can only delete completed tasks within 48 hours of image upload. Please contact an Admin or Team Leader.'
        });
        return;
      }

      if (user.role === 'Designer' && task.creatorId !== user.id && task.assigneeId !== user.id) {
        setAlertModal({
          isOpen: true,
          title: 'Permission Denied',
          message: 'You can only delete tasks you created or are assigned to.'
        });
        return;
      }
    }

    setDeleteModal({
      isOpen: true,
      taskId: id,
      title: `Delete ${task.status} Task`,
      message: `Are you sure you want to delete this ${task.status.toLowerCase()} task? This action cannot be undone.`
    });
  };

  const confirmDelete = async () => {
    const id = deleteModal.taskId;
    if (!id) return;

    try {
      await deleteDoc(doc(db, 'tasks', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `tasks/${id}`);
    }
  };

  const calculateDuration = (task: Task, type: 'work' | 'break', targetUserId?: string) => {
    const targetId = targetUserId || user.id;
    const isPrimary = task.assigneeId === targetId;
    
    let aggregatedSeconds = 0;
    let isActive = false;
    let activeStartTime = 0;

    if (isPrimary) {
      aggregatedSeconds = type === 'work' ? (task.totalWorkSeconds || 0) : (task.totalBreakSeconds || 0);
      isActive = task.activeEntryId && task.status === (type === 'work' ? 'Started' : 'Break');
      activeStartTime = (task.activeEntryStartTime as any)?.toMillis ? (task.activeEntryStartTime as any).toMillis() : task.activeEntryStartTime;
    } else {
      const collab = taskCollaborators[task.id]?.find(c => c.designerId === targetId);
      if (collab) {
        aggregatedSeconds = type === 'work' ? (collab.totalWorkSeconds || 0) : (collab.totalBreakSeconds || 0);
        // We need a way to know if a collaborator is currently working.
        // For simplicity in the UI, we'll check the main task status if the user has an active entry.
        isActive = collab.activeEntryId && (task.status === 'Started' || task.status === 'Break');
        activeStartTime = (collab.activeEntryStartTime as any)?.toMillis ? (collab.activeEntryStartTime as any).toMillis() : collab.activeEntryStartTime;
      } else {
        // Check summary fallback for completed tasks
        const summary = task.collaborationSummary?.[targetId];
        if (summary) {
          aggregatedSeconds = type === 'work' ? (summary.totalWorkSeconds || 0) : (summary.totalBreakSeconds || 0);
        }
      }
    }

    let currentSessionSeconds = 0;
    if (isActive && activeStartTime && typeof activeStartTime === 'number') {
      currentSessionSeconds = Math.floor((currentTime - activeStartTime) / 1000);
    }
    
    const totalSeconds = aggregatedSeconds + currentSessionSeconds;
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const fetchTaskDetails = async (taskId: string) => {
    try {
      const collabsSnap = await getDocs(collection(db, 'tasks', taskId, 'collaborators'));
      const filesSnap = await getDocs(collection(db, 'tasks', taskId, 'files'));
      
      const collabs = collabsSnap.docs.map(d => ({ id: d.id, ...d.data() } as TaskCollaborator));
      const files = filesSnap.docs.map(d => ({ id: d.id, ...d.data() } as TaskFile));
      
      setTaskCollaborators(prev => ({ ...prev, [taskId]: collabs }));
      setTaskFiles(prev => ({ ...prev, [taskId]: files }));
    } catch (err) {
      console.error('Error fetching task details:', err);
    }
  };

  const handleMultiUserStatusChange = async (task: Task, newStatus: TaskStatus) => {
    const isCollaborator = (task.collaboratorIds || []).includes(user.id);
    const isPrimary = task.assigneeId === user.id;

    if (!isPrimary && !isCollaborator && (newStatus === 'Started' || newStatus === 'Break')) {
      return; // Only assigned users can start/pause
    }

    if (newStatus === 'Continue Later') {
      setStatusLinkModal({ isOpen: true, taskId: task.id, status: newStatus });
      return;
    }

    setLoading(task.id);
    try {
      const now = Date.now();
      const taskRef = doc(db, 'tasks', task.id);
      
      // Handle Time Entry Closing for current user
      const myCollab = taskCollaborators[task.id]?.find(c => c.designerId === user.id);
      let myActiveEntryId = isPrimary ? task.activeEntryId : myCollab?.activeEntryId;
      let myActiveStartTime = isPrimary ? task.activeEntryStartTime : myCollab?.activeEntryStartTime;
      
      const updates: any = {};
      
      // Handle Global Status updates
      if (newStatus === 'Started') {
        if (task.status !== 'Started') updates.status = 'Started';
        // Reset individual completion when starting
        updates[`collaborationSummary.${user.id}.isCompleted`] = false;
        if (isPrimary && !task.collaborationSummary?.[user.id]?.fullName) {
          updates[`collaborationSummary.${user.id}.fullName`] = user.fullName;
        }
      } else if (['Not Started', 'Break', 'Dropped', 'Pending Approval', 'Cancelled'].includes(newStatus)) {
        if (isPrimary || user.role !== UserRole.DESIGNER) {
          updates.status = newStatus;
        }
      }

      if (newStatus === 'Completed' || newStatus === 'Resolved') {
        // Mark individual as completed in summary
        updates[`collaborationSummary.${user.id}.isCompleted`] = true;
        if (isPrimary && !task.collaborationSummary?.[user.id]?.fullName) {
          updates[`collaborationSummary.${user.id}.fullName`] = user.fullName;
        }
        
        // Prepare next summary state to check global completion
        const nextSummary = { 
          ...(task.collaborationSummary || {}), 
          [user.id]: { ...(task.collaborationSummary?.[user.id] || {}), isCompleted: true }
        };
        
        const allDesignerIds = Array.from(new Set([task.assigneeId, ...(task.collaboratorIds || [])])).filter(Boolean);
        const everyoneFinished = allDesignerIds.every(id => nextSummary[id]?.isCompleted === true);
        
        if (everyoneFinished) {
          updates.status = newStatus;
        }
      }

      if (myActiveEntryId) {
        const entryRef = doc(db, 'tasks', task.id, 'time_entries', myActiveEntryId);
        const startTimeInMs = (myActiveStartTime as any)?.toMillis ? (myActiveStartTime as any).toMillis() : myActiveStartTime;
        const duration = Math.max(0, Math.floor((now - (startTimeInMs || now)) / 1000));
        
        await updateDoc(entryRef, {
          endTime: serverTimestamp(),
          durationSeconds: duration
        });

        // Update local totals
        if (isPrimary) {
          const entrySnap = await getDoc(entryRef);
          const type = entrySnap.data()?.type;
          if (type === 'work') {
            updates.totalWorkSeconds = (task.totalWorkSeconds || 0) + duration;
          } else {
            updates.totalBreakSeconds = (task.totalBreakSeconds || 0) + duration;
          }
          updates.activeEntryId = null;
          updates.activeEntryStartTime = null;
          updates.activeEntryType = null;
        } else {
          if (myCollab) {
            const entrySnap = await getDoc(entryRef);
            const type = entrySnap.data()?.type;
            const newWorkTotal = (myCollab.totalWorkSeconds || 0) + (type === 'work' ? duration : 0);
            const newBreakTotal = (myCollab.totalBreakSeconds || 0) + (type === 'break' ? duration : 0);

            await updateDoc(doc(db, 'tasks', task.id, 'collaborators', myCollab.id), {
              totalWorkSeconds: newWorkTotal,
              totalBreakSeconds: newBreakTotal,
              activeEntryId: null,
              activeEntryStartTime: null,
              activeEntryType: null
            });

            // Sync to summary in task doc
            const summaryKey = `collaborationSummary.${user.id}`;
            updates[`${summaryKey}.totalWorkSeconds`] = newWorkTotal;
            updates[`${summaryKey}.totalBreakSeconds`] = newBreakTotal;
            updates[`${summaryKey}.activeEntryId`] = null;
            updates[`${summaryKey}.activeEntryType`] = null;
          }
        }
      }

      // Handle New Entry Creation
      if (newStatus === 'Started' || newStatus === 'Break') {
        const type = newStatus === 'Started' ? 'work' : 'break';
        const newEntryRef = await addDoc(collection(db, 'tasks', task.id, 'time_entries'), {
          userId: user.id,
          type: type,
          startTime: serverTimestamp(),
          taskId: task.id
        });

        if (isPrimary) {
          updates.activeEntryId = newEntryRef.id;
          updates.activeEntryStartTime = serverTimestamp();
          updates.activeEntryType = type;
        } else {
          if (myCollab) {
            await updateDoc(doc(db, 'tasks', task.id, 'collaborators', myCollab.id), {
              activeEntryId: newEntryRef.id,
              activeEntryStartTime: serverTimestamp(),
              activeEntryType: type
            });
            // Sync to summary
            const summaryKey = `collaborationSummary.${user.id}`;
            updates[`${summaryKey}.activeEntryId`] = newEntryRef.id;
            updates[`${summaryKey}.activeEntryType`] = type;
          }
        }
      }

      await updateDoc(taskRef, updates);
      
      // If global status changed, sync with App.tsx to trigger notifications/activity
      if (updates.status) {
        onStatusChange(task.id, updates.status as TaskStatus);
      } else if (task.projectId) {
        // If only local entry changed, still update project activity
        updateDoc(doc(db, 'projects', task.projectId), {
          updatedAt: Date.now()
        }).catch(err => console.error("Error updating project activity:", err));
      }

      await fetchTaskDetails(task.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${task.id}`);
    } finally {
      setLoading(null);
    }
  };

  const updateCreativeType = async (task: Task, newCreativeType: CreativeType) => {
    const isPrimary = task.assigneeId === user.id;
    const isCollaborator = (task.collaboratorIds || []).includes(user.id);

    try {
      if (isPrimary || user.role !== UserRole.DESIGNER) {
        // If primary designer or Admin/TL, update the main task creativeType
        await updateDoc(doc(db, 'tasks', task.id), { creativeType: newCreativeType });
      } else if (isCollaborator) {
        // If collaborator, update their specific creativeType in the subcollection and summary
        const collab = taskCollaborators[task.id]?.find(c => c.designerId === user.id);
        if (collab) {
          await updateDoc(doc(db, 'tasks', task.id, 'collaborators', collab.id), {
            creativeType: newCreativeType
          });
          
          // Update the summary in the task document
          await updateDoc(doc(db, 'tasks', task.id), {
            [`collaborationSummary.${user.id}.creativeType`]: newCreativeType
          });
          
          fetchTaskDetails(task.id);
        } else {
          // Update summary in task document (fallback if collab doc not yet loaded)
          await updateDoc(doc(db, 'tasks', task.id), {
            [`collaborationSummary.${user.id}.creativeType`]: newCreativeType
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${task.id}`);
    }
  };

  const removeCollaborator = async (taskId: string, designerId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    
    // Only Admin, Team Leader, or Primary Designer can remove collaborators
    const isPrimaryOwner = task.assigneeId === user.id;
    const isPrivileged = user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER;
    
    if (!isPrimaryOwner && !isPrivileged) {
      alert('Only the task owner or leaders can remove collaborators.');
      return;
    }

    if (!window.confirm('Are you sure you want to remove this collaborator? Past time logs will be retained.')) return;
    try {
      const taskRef = doc(db, 'tasks', taskId);
      const collabSnap = await getDocs(query(collection(db, 'tasks', taskId, 'collaborators'), where('designerId', '==', designerId)));
      
      for (const d of collabSnap.docs) {
        await deleteDoc(d.ref);
      }

      const updates: any = {
        collaboratorIds: arrayRemove(designerId)
      };
      // We keep the summary for history but remove from IDs list
      await updateDoc(taskRef, updates);
      await fetchTaskDetails(taskId);
    } catch (err) {
      console.error('Error removing collaborator:', err);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const handleImageUpload = async (id: string, file: File) => {
    if (!file) return;
    
    // Check file type
    if (!file.type.startsWith('image/')) {
      setAlertModal({
        isOpen: true,
        title: 'Invalid File Type',
        message: 'Please upload an image file.'
      });
      return;
    }

    setUploadingTaskId(id);
    try {
      // Compress image before uploading to stay within Firestore 1MB limit
      const compressedBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
          const img = new Image();
          img.src = event.target?.result as string;
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 1200;
            const MAX_HEIGHT = 1200;
            let width = img.width;
            let height = img.height;

            if (width > height) {
              if (width > MAX_WIDTH) {
                height *= MAX_WIDTH / width;
                width = MAX_WIDTH;
              }
            } else {
              if (height > MAX_HEIGHT) {
                width *= MAX_HEIGHT / height;
                height = MAX_HEIGHT;
              }
            }
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0, width, height);
            // Use lower quality to ensure it fits in Firestore (base64 adds ~33% overhead)
            resolve(canvas.toDataURL('image/jpeg', 0.6));
          };
          img.onerror = () => reject(new Error('Failed to load image'));
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
      });

      await updateTask(id, { imageUrl: compressedBase64, imageUploadedAt: Date.now() });
    } catch (err) {
      console.error('Image upload error:', err instanceof Error ? err.message : String(err));
      setAlertModal({
        isOpen: true,
        title: 'Upload Failed',
        message: 'Failed to upload image. Please try a smaller file or check your connection.'
      });
    } finally {
      setUploadingTaskId(null);
    }
  };

  const sortedTasks = useMemo(() => {
    // Drop off "Continue Later" tasks from 'All' view if they have a link
    let filtered = filter === 'All' 
      ? tasks.filter(t => t.status !== 'Continue Later' || !t.openFileLink)
      : tasks.filter(t => t.status === filter);
    
    // Filter by work view for Admin and Team Leader
    if (workView === 'mine') {
      filtered = filtered.filter(t => 
        t.assigneeId === user.id || 
        t.creatorId === user.id || 
        t.collaboratorIds?.includes(user.id) ||
        t.pendingCollaboratorIds?.includes(user.id)
      );
    }

    // Role-based additional filters (Primarily for Admin/Team Leader viewing 'All Work')
    if (user.role !== UserRole.DESIGNER && workView === 'all') {
      if (teamFilter !== 'All') {
        filtered = filtered.filter(t => t.teamId === teamFilter);
      }
      if (designerFilter !== 'All') {
        filtered = filtered.filter(t => t.assigneeId === designerFilter);
      }
      if (clientFilter !== 'All') {
        filtered = filtered.filter(t => t.clientId === clientFilter);
      }
      if (newChangeFilter !== 'All') {
        filtered = filtered.filter(t => t.newChange === newChangeFilter);
      }
      if (creativeTypeFilter !== 'All') {
        filtered = filtered.filter(t => t.creativeType === creativeTypeFilter);
      }
    }

    // Search filter
    if (searchFilter) {
      const query = searchFilter.toLowerCase();
      filtered = filtered.filter(t => {
        const client = clients.find(c => c.id === t.clientId);
        const designer = users.find(u => u.id === t.assigneeId);
        return (t.projectDescription || '').toLowerCase().includes(query) ||
               (t.creativeId || '').toLowerCase().includes(query) ||
               (client?.name || '').toLowerCase().includes(query) ||
               (designer?.fullName || '').toLowerCase().includes(query);
      });
    }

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
        default: startDate = new Date(0);
      }
      filtered = filtered.filter(t => isAfter(t.createdAt, startDate));
    }

    // Filter by project id if provided
    if (filterProjectId) {
      filtered = filtered.filter(t => t.projectId === filterProjectId);
    }

    return [...filtered].sort((a, b) => {
      const pinnedStatuses: TaskStatus[] = ['Break', 'Continue Later', 'Pending Approval'];
      const aPinned = pinnedStatuses.includes(a.status);
      const bPinned = pinnedStatuses.includes(b.status);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      
      const aStarted = a.status === 'Started';
      const bStarted = b.status === 'Started';
      if (aStarted && !bStarted) return -1;
      if (!aStarted && bStarted) return 1;

      return b.createdAt - a.createdAt;
    });
  }, [tasks, filter, timeFilter, customRange, workView, user.id, user.role, teamFilter, designerFilter, clientFilter, newChangeFilter, creativeTypeFilter, searchFilter, clients, users, filterProjectId, projects]);

  useEffect(() => {
    if (highlightTaskId) {
      setFilter('All');
      setTeamFilter('All');
      setDesignerFilter('All');
      setClientFilter('All');
      setNewChangeFilter('All');
      setCreativeTypeFilter('All');
      setSearchFilter('');
      setWorkView('all');
      setTimeFilter('All');
    }
  }, [highlightTaskId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filter, timeFilter, customRange, workView, teamFilter, designerFilter, clientFilter, newChangeFilter, creativeTypeFilter, searchFilter, itemsPerPage]);

  const paginatedTasks = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedTasks.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedTasks, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(sortedTasks.length / itemsPerPage);

  useEffect(() => {
    if (highlightTaskId) {
      const taskIndex = sortedTasks.findIndex(t => t.id === highlightTaskId);
      if (taskIndex !== -1) {
        const pageOfTask = Math.ceil((taskIndex + 1) / itemsPerPage);
        if (pageOfTask !== currentPage) {
          setCurrentPage(pageOfTask);
        }
      }
    }
  }, [highlightTaskId, sortedTasks, itemsPerPage, currentPage]);

  useEffect(() => {
    if (highlightTaskId) {
      // Small timeout to allow page switch rendering before scrolling
      const timer = setTimeout(() => {
        const element = document.getElementById(`task-${highlightTaskId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const clearTimer = setTimeout(() => {
            if (onClearHighlightTask) onClearHighlightTask();
          }, 5000);
          return () => clearTimeout(clearTimer);
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [highlightTaskId, paginatedTasks, onClearHighlightTask]);

  const getExistingCreativeIds = (currentTask: Task) => {
    const relevantTasks = tasks.filter(t => 
      t.id !== currentTask.id && 
      t.newChange === 'New' && 
      t.clientId === currentTask.clientId && 
      t.creativeId
    );

    if (!creativeSearch) {
      return Array.from(new Set(relevantTasks.map(t => t.creativeId)));
    }

    const searchLower = creativeSearch.toLowerCase();
    return Array.from(new Set(relevantTasks
      .filter(t => 
        t.creativeId.toLowerCase().includes(searchLower) || 
        t.projectDescription.toLowerCase().includes(searchLower)
      )
      .map(t => t.creativeId)
    ));
  };

  const filteredClients = useMemo(() => {
    if (user.role === 'Admin') return clients;
    const userTeam = teams.find(t => t.id === user.teamId);
    if (!userTeam) return [];
    return clients.filter(c => userTeam.clientIds?.includes(c.id));
  }, [clients, teams, user]);

  return (
    <div className="p-6 space-y-6">
      {viewingUser && (
        <div className="bg-indigo-600 text-white p-4 rounded-2xl flex items-center justify-between shadow-lg animate-in slide-in-from-top-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-md">
              <Shield size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold">Viewing {viewingUser.fullName}'s Design Log</h2>
              <p className="text-indigo-100 text-sm">
                {viewingUser.isTagMode 
                  ? "This designer is in Tag Mode. You can tag along with their active tasks." 
                  : "Viewing this designer's log. Tag Mode is currently inactive."}
              </p>
            </div>
          </div>
          <button 
            onClick={onClearViewingDesigner}
            className="px-4 py-2 bg-white text-indigo-600 rounded-xl font-bold hover:bg-indigo-50 transition-colors shadow-sm"
          >
            Back to My Log
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-6">
        <div className="flex items-center gap-6">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Design Production Log</h1>
          {(user.role === 'Admin' || user.role === 'Team Leader' || user.role === 'Designer') && (
            <button
              onClick={addTask}
              disabled={!!loading}
              className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50"
            >
              {loading === 'adding' ? <Loader2 className="animate-spin" size={20} /> : <Plus size={20} />}
              Add New Task
            </button>
          )}
        </div>

        {(user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER) && !viewingDesignerId && (
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            <button
              onClick={() => setWorkView('mine')}
              className={cn(
                "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                workView === 'mine' 
                  ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
              )}
            >
              My Work
            </button>
            <button
              onClick={() => setWorkView('all')}
              className={cn(
                "px-4 py-1.5 text-xs font-bold rounded-lg transition-all",
                workView === 'all' 
                  ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                  : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
              )}
            >
              {user.role === UserRole.ADMIN ? 'All Work' : 'Team Work'}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2 p-1 bg-slate-100/50 dark:bg-slate-800/50 rounded-xl w-fit border border-slate-200 dark:border-slate-700">
          {['All', 'Completed', 'Resolved', 'Started', 'Break', 'Continue Later', 'Pending Approval', 'Cancelled'].map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s as any)}
              className={cn(
                "px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all rounded-lg",
                filter === s 
                  ? "bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm ring-1 ring-slate-200 dark:ring-slate-600" 
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-700/50"
              )}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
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
          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Time Range:</span>
          <TimeRangeDropdown value={timeFilter} onChange={setTimeFilter} />
        </div>
      </div>

      {/* Admin/Team Leader Filters */}
      {(user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER) && workView === 'all' && (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4 p-5 bg-slate-50 dark:bg-slate-800/20 rounded-2xl border border-slate-200 dark:border-slate-800 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Team
            </label>
            <select 
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                setDesignerFilter('All'); // Reset designer when team changes
              }}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
            >
              <option value="All">All Teams</option>
              {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Designer
            </label>
            <select 
              value={designerFilter}
              onChange={(e) => setDesignerFilter(e.target.value)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
            >
              <option value="All">All Designers</option>
              {users.filter(u => teamFilter === 'All' || u.teamId === teamFilter).map(u => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Client
            </label>
            <select 
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
            >
              <option value="All">All Clients</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              New/Change
            </label>
            <select 
              value={newChangeFilter}
              onChange={(e) => setNewChangeFilter(e.target.value as any)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
            >
              <option value="All">All types</option>
              <option value="New">New</option>
              <option value="Change">Change</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Creative Type
            </label>
            <select 
              value={creativeTypeFilter}
              onChange={(e) => setCreativeTypeFilter(e.target.value as any)}
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
            >
              <option value="All">All Formats</option>
              <option value="Static">Static</option>
              <option value="Reel">Reel</option>
              <option value="Carousel">Carousel</option>
              <option value="Adapt">Adapt</option>
              <option value="Story">Story</option>
              <option value="Motion Graphics">Motion Graphics</option>
              <option value="Video Editing">Video Editing</option>
              <option value="AI Video">AI Video</option>
              <option value="AI Storyboarding">AI Storyboarding</option>
              <option value="Reel Video">Reel Video</option>
              <option value="Production Video">Production Video</option>
              <option value="Animation Video">Animation Video</option>
            </select>
          </div>

          <div className="space-y-2 text-left">
            <label className="flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
              Search Item
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
              <input
                type="text"
                placeholder="Description, ID..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium dark:text-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between col-span-full pt-2 border-t border-slate-200 dark:border-slate-800">
            <p className="text-[10px] text-slate-400 font-medium">Filtering {sortedTasks.length} results</p>
            {(teamFilter !== 'All' || designerFilter !== 'All' || clientFilter !== 'All' || newChangeFilter !== 'All' || creativeTypeFilter !== 'All' || searchFilter !== '') && (
              <button 
                onClick={() => {
                  setTeamFilter('All');
                  setDesignerFilter('All');
                  setClientFilter('All');
                  setNewChangeFilter('All');
                  setCreativeTypeFilter('All');
                  setSearchFilter('');
                }}
                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              >
                <X size={12} />
                Clear All Filters
              </button>
            )}
          </div>
        </div>
      )}

      <div className="overflow-auto max-h-[calc(100vh-320px)] bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 custom-scrollbar sticky-table-container">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
              <th className="p-4 min-w-[140px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">
                {viewingDesignerId ? 'Tag Along / Time' : 'Auto Time Log'}
              </th>
              <th className="p-4 min-w-[180px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Working Team *</th>
              <th className="p-4 min-w-[160px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Designer *</th>
      <th className="p-4 min-w-[180px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Client *</th>
      {!filterProjectId && <th className="p-4 min-w-[180px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Project</th>}
      <th className="p-4 min-w-[120px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">New/Change</th>
              <th className="p-4 min-w-[220px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Project Desc</th>
              <th className="p-4 min-w-[140px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Creative Type</th>
              <th className="p-4 min-w-[250px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Creative ID</th>
              <th className="p-4 min-w-[160px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Status</th>
              <th className="p-4 min-w-[100px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Work Hours</th>
              <th className="p-4 min-w-[100px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Break Hours</th>
              <th className="p-4 min-w-[120px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Portfolio Image</th>
              <th className="p-4 min-w-[120px] text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {paginatedTasks.map((task) => {
              const isWithin48h = task.imageUploadedAt && (Date.now() - task.imageUploadedAt < 48 * 60 * 60 * 1000);
              
              // Isolation variables
              const isPrimary = task.assigneeId === user.id;
              const myCollabRec = taskCollaborators[task.id]?.find(c => c.designerId === user.id);
              const myActiveEntryId = isPrimary ? task.activeEntryId : myCollabRec?.activeEntryId;
              const myActiveEntryType = isPrimary ? (task as any).activeEntryType : myCollabRec?.activeEntryType;
              const isUserStarted = !!myActiveEntryId && (myActiveEntryType === 'work' || !myActiveEntryType);
              const isUserOnBreak = !!myActiveEntryId && myActiveEntryType === 'break';
              const isUserCompleted = task.collaborationSummary?.[user.id]?.isCompleted === true;
              const isCollaborator = (task.collaboratorIds || []).includes(user.id);
              const canEditGlobal = isPrimary || user.role !== UserRole.DESIGNER;
              const canEditDescription = canEditGlobal || isCollaborator;

              return (
              <React.Fragment key={task.id}>
                <tr id={`task-${task.id}`} className={cn(
                  "hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors",
                  highlightTaskId === task.id && "bg-indigo-50 dark:bg-indigo-900/40 ring-2 ring-indigo-500 ring-inset z-10 relative",
                  (task.status === 'Break' || task.status === 'Continue Later' || task.status === 'Pending Approval' || isUserOnBreak) && "bg-amber-50/50 dark:bg-amber-900/10",
                  (task.status === 'Completed' || task.status === 'Resolved') && "opacity-75 grayscale-[0.2]",
                  isUserStarted && "bg-green-50/30 dark:bg-green-900/10",
                  isUserCompleted && task.status === 'Started' && "bg-blue-50/10 dark:bg-blue-900/5"
                )}>
                  <td className="p-4 text-sm text-slate-600 dark:text-slate-400">
                    <div className="flex items-center gap-3">
                      {viewingDesignerId && viewingUser?.isTagMode && user.role === UserRole.DESIGNER && (
                        <input
                          type="radio"
                          name={`tag-along-${task.id}`}
                          checked={false}
                          onChange={() => handleTagAlong(task)}
                          className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 cursor-pointer accent-indigo-600"
                          title="Tag Along"
                        />
                      )}
                      <span>{task.createdAt ? format(task.createdAt, 'dd/MM/yy HH:mm') : '-'}</span>
                    </div>
                  </td>
                  <td className="p-4">
                    <select
                      value={task.teamId}
                      disabled={task.status === 'Completed' || task.status === 'Resolved' || user.role === 'Designer'}
                      onChange={(e) => updateTask(task.id, { teamId: e.target.value })}
                      className={cn(
                        "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                        !task.teamId && "border-red-500/50 dark:border-red-500/50 bg-red-50/30 dark:bg-red-900/10",
                        (task.status === 'Completed' || task.status === 'Resolved' || user.role === 'Designer') && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <option className="text-slate-900" value="">Select Team</option>
                      {teams.map(t => <option className="text-slate-900" key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </td>
                  <td className="p-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={task.assigneeId}
                          disabled={task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal}
                          onChange={(e) => updateTask(task.id, { assigneeId: e.target.value })}
                          className={cn(
                            "flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                            !task.assigneeId && canEditGlobal && "border-red-500/50 dark:border-red-500/50 bg-red-50/30 dark:bg-red-900/10",
                            (task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal) && "cursor-not-allowed opacity-60"
                          )}
                        >
                          <option className="text-slate-900" value="">Select Designer</option>
                          {users
                            .filter(u => u.role === UserRole.ADMIN || u.id === task.assigneeId || !task.teamId || u.teamId === task.teamId)
                            .map(u => <option className="text-slate-900" key={u.id} value={u.id}>{u.fullName}</option>)}
                        </select>
                        {task.collaboratorIds && task.collaboratorIds.length > 0 && (
                          <div className="relative group/collabs shrink-0">
                            <span className="bg-indigo-600 text-white text-[10px] font-bold px-1.5 py-1 rounded shadow-sm cursor-help hover:bg-indigo-700 transition-colors">
                              +{task.collaboratorIds.length}
                            </span>
                            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-3 bg-slate-900 text-white text-[10px] rounded-xl opacity-0 group-hover/collabs:opacity-100 transition-all pointer-events-none z-50 shadow-xl border border-slate-700 w-48 space-y-2">
                               <p className="font-bold border-b border-slate-700 pb-1 uppercase tracking-widest text-[8px]">Collaborators</p>
                               {(task.collaboratorIds || []).map(id => {
                                 const summary = task.collaborationSummary?.[id];
                                 return (
                               <div key={id} className="flex flex-col gap-0.5">
                                     <div className="flex items-center justify-between gap-2">
                                       <p className="font-bold">{summary?.fullName || id.slice(0, 5)}</p>
                                       {summary?.creativeType && (
                                         <span className="text-[7px] bg-indigo-500/20 text-indigo-300 px-1 rounded font-bold uppercase truncate max-w-[60px]">
                                           {summary.creativeType}
                                         </span>
                                       )}
                                     </div>
                                     <p className="text-slate-400 font-medium italic">{summary?.reason}</p>
                                   </div>
                                 );
                               })}
                            </div>
                          </div>
                        )}
                      </div>
                      {task.collaboratorIds && task.collaboratorIds.length > 0 && (
                        <button 
                          onClick={() => {
                            if (expandedSummary === task.id) setExpandedSummary(null);
                            else { setExpandedSummary(task.id); fetchTaskDetails(task.id); }
                          }}
                          className="flex items-center gap-1 text-[9px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline uppercase tracking-tighter"
                        >
                          {expandedSummary === task.id ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                           View Collab Summary
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="p-4">
                    <select
                      value={task.clientId}
                      disabled={task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal}
                      onChange={(e) => updateTask(task.id, { clientId: e.target.value })}
                      className={cn(
                        "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                        !task.clientId && canEditGlobal && "border-red-500/50 dark:border-red-500/50 bg-red-50/30 dark:bg-red-900/10",
                        (task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal) && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <option className="text-slate-900" value="">Select Client</option>
                      {filteredClients.map(c => <option className="text-slate-900" key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </td>
                  {!filterProjectId && (
                    <td className="p-4">
                      <select
                        value={task.projectId || ''}
                        disabled={task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal}
                        onChange={(e) => updateTask(task.id, { projectId: e.target.value })}
                        className={cn(
                          "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                          (task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal) && "cursor-not-allowed opacity-60"
                        )}
                      >
                        <option className="text-slate-900" value="">None (Individual)</option>
                        {projects
                          .filter(p => !task.clientId || p.clientId === task.clientId)
                          .map(p => <option className="text-slate-900" key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
                  )}
                  <td className="p-4">
                    <select
                      value={task.newChange}
                      disabled={task.status === 'Completed' || task.status === 'Resolved' || !canEditGlobal}
                      onChange={(e) => updateTask(task.id, { newChange: e.target.value as NewChange })}
                      className={cn(
                        "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                        (task.status === 'Completed' || task.status === 'Resolved') && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <option className="text-slate-900" value="New">New</option>
                      <option className="text-slate-900" value="Change">Change</option>
                    </select>
                  </td>
                  <td className="p-4">
                    <input
                      type="text"
                      value={task.projectDescription}
                      disabled={task.status === 'Completed' || task.status === 'Resolved' || !canEditDescription}
                      placeholder="Enter description..."
                      onChange={(e) => updateTask(task.id, { projectDescription: e.target.value })}
                      className={cn(
                        "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all placeholder:text-slate-300 dark:placeholder:text-slate-600 hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                        (task.status === 'Completed' || task.status === 'Resolved' || !canEditDescription) && "cursor-not-allowed opacity-60"
                      )}
                    />
                  </td>
                  <td className="p-4">
                    <select
                      value={((task.collaboratorIds || []).includes(user.id) && task.assigneeId !== user.id && task.collaborationSummary?.[user.id]?.creativeType) ? task.collaborationSummary[user.id].creativeType : task.creativeType}
                      disabled={task.status === 'Completed' || task.status === 'Resolved' || isUserStarted || isUserOnBreak || (!canEditGlobal && !((task.collaboratorIds || []).includes(user.id)))}
                      onChange={(e) => updateCreativeType(task, e.target.value as CreativeType)}
                      className={cn(
                        "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                        (task.status === 'Completed' || task.status === 'Resolved') && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <option className="text-slate-900" value="Static">Static</option>
                      <option className="text-slate-900" value="Reel">Reel</option>
                      <option className="text-slate-900" value="Carousel">Carousel</option>
                      <option className="text-slate-900" value="Adapt">Adapt</option>
                      <option className="text-slate-900" value="Story">Story</option>
                      <option className="text-slate-900" value="Motion Graphics">Motion Graphics</option>
                      <option className="text-slate-900" value="Video Editing">Video Editing</option>
                      <option className="text-slate-900" value="AI Video">AI Video</option>
                      <option className="text-slate-900" value="AI Storyboarding">AI Storyboarding</option>
                      <option className="text-slate-900" value="Reel Video">Reel Video</option>
                      <option className="text-slate-900" value="Production Video">Production Video</option>
                      <option className="text-slate-900" value="Animation Video">Animation Video</option>
                    </select>
                  </td>
                  <td className="p-4 text-sm font-mono text-slate-600 dark:text-slate-400 group/id">
                    <div className="flex flex-col gap-1">
                      {task.taggedDesignerIds && task.taggedDesignerIds.length > 1 && (
                        <span className="text-[9px] font-bold bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 px-1.5 py-0.5 rounded w-fit uppercase tracking-tighter">
                          Shared Creative
                        </span>
                      )}
                      {task.newChange === 'New' ? (
                        <div className="flex items-center gap-2">
                          <span className="whitespace-nowrap" title={isCollaborator && task.assigneeId !== user.id && task.collaborationSummary?.[user.id]?.creativeType ? generateCreativeId({...task, creativeType: task.collaborationSummary[user.id].creativeType}) : (task.creativeId || '-')}>
                            {isCollaborator && task.assigneeId !== user.id && task.collaborationSummary?.[user.id]?.creativeType 
                              ? generateCreativeId({...task, creativeType: task.collaborationSummary[user.id].creativeType}) 
                              : (task.creativeId || '-')}
                          </span>
                          {task.creativeId && (
                            <button
                              onClick={() => {
                                const idToCopy = isCollaborator && task.assigneeId !== user.id && task.collaborationSummary?.[user.id]?.creativeType 
                                  ? generateCreativeId({...task, creativeType: task.collaborationSummary[user.id].creativeType}) 
                                  : task.creativeId;
                                if (idToCopy) copyToClipboard(idToCopy);
                              }}
                              className="p-1 opacity-0 group-hover/id:opacity-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-all text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                              title="Copy ID"
                            >
                              <Copy size={14} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="relative">
                          <div className="relative">
                            <input
                              type="text"
                              value={isCreativeDropdownOpen === task.id ? creativeSearch : (task.creativeId || '')}
                              placeholder="Search Creative ID..."
                              onFocus={() => {
                                setIsCreativeDropdownOpen(task.id);
                                setCreativeSearch(task.creativeId || '');
                              }}
                              onChange={(e) => setCreativeSearch(e.target.value)}
                              disabled={task.status === 'Completed' || task.status === 'Resolved'}
                              className={cn(
                                "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md pl-8 pr-3 py-2 text-sm font-medium text-slate-700 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all placeholder:text-slate-300 dark:placeholder:text-slate-600",
                                (task.status === 'Completed' || task.status === 'Resolved') && "cursor-not-allowed opacity-60"
                              )}
                            />
                            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            {isCreativeDropdownOpen === task.id && (
                              <button 
                                onClick={() => setIsCreativeDropdownOpen(null)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                          
                          <AnimatePresence>
                            {isCreativeDropdownOpen === task.id && (
                              <>
                                <div 
                                  className="fixed inset-0 z-10" 
                                  onClick={() => setIsCreativeDropdownOpen(null)} 
                                />
                                <motion.div
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -10 }}
                                  className="absolute left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl z-20 max-h-60 overflow-y-auto"
                                >
                                  {getExistingCreativeIds(task).length > 0 ? (
                                    getExistingCreativeIds(task).map(id => (
                                      <button
                                        key={id}
                                        onClick={() => {
                                          updateTask(task.id, { creativeId: id });
                                          setIsCreativeDropdownOpen(null);
                                          setCreativeSearch('');
                                        }}
                                        className="w-full text-left px-4 py-2 text-sm hover:bg-indigo-50 dark:hover:bg-indigo-900/20 text-slate-700 dark:text-slate-300 transition-colors border-b border-slate-100 dark:border-slate-800 last:border-0"
                                      >
                                        {id}
                                      </button>
                                    ))
                                  ) : (
                                    <div className="px-4 py-3 text-sm text-slate-400 italic text-center">
                                      No matching creative IDs found
                                    </div>
                                  )}
                                </motion.div>
                              </>
                            )}
                          </AnimatePresence>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      <select
                        value={isUserStarted ? 'Started' : isUserOnBreak ? 'Break' : isUserCompleted ? 'Completed' : task.status}
                        disabled={(task.status === 'Completed' || task.status === 'Resolved') || (!canEditGlobal && !((task.collaboratorIds || []).includes(user.id)))}
                        onChange={(e) => handleMultiUserStatusChange(task, e.target.value as TaskStatus)}
                        className={cn(
                          "w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all cursor-pointer hover:border-indigo-500/50 dark:hover:border-indigo-500/50",
                          (task.status === 'Started' || isUserStarted) && "text-green-600 dark:text-green-400 font-bold",
                          (task.status === 'Break' || task.status === 'Continue Later' || task.status === 'Pending Approval' || isUserOnBreak) && "text-amber-600 dark:text-amber-400 font-bold",
                          (task.status === 'Completed' || task.status === 'Resolved' || isUserCompleted) && "text-blue-600 dark:text-blue-400 font-bold",
                          (task.status === 'Cancelled' || task.status === 'Dropped') && "text-slate-400 dark:text-slate-500 font-bold italic"
                        )}
                      >
                        <option className="text-slate-900" value="Not Started">Not Started</option>
                        <option className="text-slate-900" value="Started">Started</option>
                        <option className="text-slate-900" value="Break">Break</option>
                        <option className="text-slate-900" value="Continue Later">Continue Later</option>
                        <option className="text-slate-900" value="Completed">Completed</option>
                        <option className="text-slate-900" value="Resolved">Resolved</option>
                        <option className="text-slate-900" value="Dropped">Dropped</option>
                        <option className="text-slate-900" value="Pending Approval">Pending Approval</option>
                        <option className="text-slate-900" value="Cancelled">Cancelled</option>
                      </select>
                      {task.feedback?.status === 'pending' && (
                        <div className="relative group/feedback">
                          <button 
                            onClick={() => setViewingFeedback(task)}
                            className="bg-red-500 text-white p-1 rounded-full animate-bounce hover:bg-red-600 transition-colors"
                          >
                            <Bell size={12} />
                          </button>
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 p-2 bg-slate-900 text-white text-[10px] rounded-lg opacity-0 group-hover/feedback:opacity-100 transition-opacity pointer-events-none z-10 shadow-xl border border-slate-700">
                            <p className="font-bold mb-1 text-red-400">Change Requested:</p>
                            <p className="italic">"{task.feedback.comment}"</p>
                            <p className="mt-1 text-slate-400">Click to resolve</p>
                          </div>
                        </div>
                      )}
                      {(user.role === 'Admin' || user.role === 'Team Leader') && (
                        <button 
                          onClick={() => setViewingFeedback(task)}
                          className="bg-slate-100 dark:bg-slate-800 text-slate-500 p-1 rounded-md hover:bg-red-500 hover:text-white transition-all text-[9px] font-bold uppercase tracking-tighter"
                          title="Give Feedback"
                        >
                          Feedback
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-sm font-mono text-slate-600 dark:text-slate-400">
                    <div className="space-y-0.5">
                      {(() => {
                        const isPrimary = task.assigneeId === user.id;
                        const isCollab = task.collaboratorIds?.includes(user.id);
                        const showMyCollab = isCollab && !isPrimary;
                        
                        return (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[9px] uppercase font-bold text-slate-400">
                                {isPrimary ? 'Mine' : 'Primary'}
                              </span>
                              <span>{calculateDuration(task, 'work', task.assigneeId)}</span>
                            </div>
                            {showMyCollab && (
                              <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 font-bold border-t border-slate-100 dark:border-slate-800 pt-0.5">
                                <span className="text-[9px] uppercase">My Collab</span>
                                <span>{calculateDuration(task, 'work', user.id)}</span>
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {task.collaboratorIds && task.collaboratorIds.length > 0 && (
                        <div className="flex items-center justify-between text-indigo-600 dark:text-indigo-400 font-bold border-t border-slate-100 dark:border-slate-800 pt-0.5 mt-0.5">
                          <span className="text-[9px] uppercase">Total</span>
                          <span>
                            {(() => {
                              const primaryWork = task.totalWorkSeconds || 0;
                              const collabSummary = task.collaborationSummary || {};
                              const collabWork = Object.keys(collabSummary).reduce((acc, designerId) => {
                                return acc + (collabSummary[designerId].totalWorkSeconds || 0);
                              }, 0);
                              const total = primaryWork + collabWork;
                              const h = Math.floor(total / 3600);
                              const m = Math.floor((total % 3600) / 60);
                              const s = total % 60;
                              return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                            })()}
                          </span>
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-sm font-mono text-slate-600 dark:text-slate-400">
                    <div className="space-y-0.5">
                      {(() => {
                        const isPrimary = task.assigneeId === user.id;
                        const isCollab = task.collaboratorIds?.includes(user.id);
                        
                        return (
                          <>
                            <div className="flex items-center justify-between">
                              <span className="text-[9px] uppercase font-bold text-slate-400">
                                {isPrimary ? 'Mine' : 'Primary'}
                              </span>
                              <span>{calculateDuration(task, 'break', task.assigneeId)}</span>
                            </div>
                            {isCollab && !isPrimary && (
                              <div className="flex items-center justify-between text-slate-400 font-bold border-t border-slate-100 dark:border-slate-800 pt-0.5">
                                <span className="text-[9px] uppercase">My Collab</span>
                                <span>{calculateDuration(task, 'break', user.id)}</span>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      {/* Add Collaborator Button */}
                      {(user.role !== UserRole.DESIGNER || task.assigneeId === user.id || !!viewingDesignerId) && (
                        <button
                          onClick={() => setCollaboratorTask(task)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded transition-all"
                          title="Add Collaborator"
                        >
                          <UserPlus size={16} />
                        </button>
                      )}
                      {uploadingTaskId === task.id ? (
                        <div className="p-2 text-indigo-600 dark:text-indigo-400 animate-spin">
                          <Loader2 size={18} />
                        </div>
                      ) : (task.creativeType === 'Reel' || task.creativeType === 'Carousel' || task.creativeType === 'Adapt' || task.newChange === 'Change' || (task.collaboratorIds || []).length > 0) ? (
                        <button 
                          onClick={() => { setUploadTask(task); fetchTaskDetails(task.id); }}
                          disabled={task.status !== 'Completed' && task.status !== 'Resolved'}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm",
                            (task.status !== 'Completed' && task.status !== 'Resolved')
                              ? "bg-slate-50 dark:bg-slate-900 text-slate-300 dark:text-slate-700 cursor-not-allowed border border-slate-100 dark:border-slate-800"
                              : (task.fileCount ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600")
                          )}
                          title={task.status !== 'Completed' && task.status !== 'Resolved' ? "Complete task to upload" : ""}
                        >
                          <Upload size={14} />
                          {task.fileCount || 'Upload'}
                        </button>
                      ) : task.imageUrl ? (
                        <div className="relative group/img">
                          <img 
                            src={task.imageUrl} 
                            alt="Task preview" 
                            onClick={() => onImageClick(task.id)}
                            className="w-10 h-10 rounded object-cover border border-slate-200 dark:border-slate-700 cursor-pointer hover:ring-2 hover:ring-indigo-500 transition-all"
                            referrerPolicy="no-referrer"
                          />
                          {(task.status === 'Completed' || task.status === 'Resolved') && (user.role !== 'Designer' || isWithin48h) && (
                            <button 
                              onClick={() => updateTask(task.id, { imageUrl: deleteField() as any, imageUploadedAt: deleteField() as any })}
                              className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 opacity-0 group-hover/img:opacity-100 transition-opacity"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>
                      ) : (task.status === 'Completed' || task.status === 'Resolved') ? (
                        VIDEO_TYPES.includes(task.creativeType) ? (
                          <button
                            onClick={() => setStatusLinkModal({ isOpen: true, taskId: task.id, status: 'Completed' })}
                            className="p-2 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-all"
                            title="Upload Video Link"
                          >
                            <LinkIcon size={18} />
                          </button>
                        ) : (
                          <label className="cursor-pointer p-2 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-all">
                            <Upload size={18} />
                            <input 
                              type="file" 
                              accept="image/*" 
                              className="hidden" 
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleImageUpload(task.id, file);
                              }}
                            />
                          </label>
                        )
                      ) : (
                        <div className="p-2 text-slate-200 dark:text-slate-800 cursor-not-allowed" title="Complete task to upload image">
                          <Upload size={18} />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      {(task.status === 'Completed' || task.status === 'Resolved') && (
                        <button
                          onClick={() => onToggleFavourite(task.id)}
                          className={cn(
                            "p-1.5 rounded transition-all",
                            task.isFavourite 
                              ? "text-amber-500 bg-amber-50 dark:bg-amber-900/20" 
                              : "text-slate-400 dark:text-slate-500 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                          )}
                          title={task.isFavourite ? "Remove from Portfolio" : "Add to Portfolio"}
                        >
                          <Star size={16} fill={task.isFavourite ? "currentColor" : "none"} />
                        </button>
                      )}
                      
                      {/* Isolate Controls: Each user sees their own Play/Pause */}
                      {(task.status !== 'Completed' && task.status !== 'Resolved' && !isUserStarted) && (
                        <div className="flex items-center gap-1">
                          {isUserCompleted ? (
                            <div className="flex items-center gap-1.5 px-2 py-1 bg-blue-50 dark:bg-blue-900/20 rounded-md border border-blue-100 dark:border-blue-800">
                               <CheckCircle2 size={14} className="text-blue-500" />
                               <span className="text-[9px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-tighter">Done</span>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleMultiUserStatusChange(task, 'Started')}
                              disabled={isPrimary && (!task.teamId || !task.assigneeId || !task.clientId || !task.projectDescription)}
                              className={cn(
                                "p-1.5 rounded transition-colors",
                                (isPrimary && (!task.teamId || !task.assigneeId || !task.clientId || !task.projectDescription))
                                  ? "text-slate-200 dark:text-slate-700 cursor-not-allowed" 
                                  : "text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20"
                              )}
                              title={(isPrimary && (!task.teamId || !task.assigneeId || !task.clientId || !task.projectDescription)) ? "Fill all required fields to start" : "Start"}
                            >
                              <Play size={16} />
                            </button>
                          )}
                          
                          {isUserCompleted && (
                            <button
                              onClick={() => handleMultiUserStatusChange(task, 'Started')}
                              className="p-1.5 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded transition-colors"
                              title="Resume My Work"
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                        </div>
                      )}

                      {isUserStarted && (
                        <>
                          <button
                            onClick={() => handleMultiUserStatusChange(task, 'Break')}
                            className="p-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded transition-colors"
                            title="Pause"
                          >
                            <Pause size={16} />
                          </button>
                          <button
                            onClick={() => handleMultiUserStatusChange(task, 'Completed')}
                            className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded transition-colors"
                            title="Complete Overall Task"
                          >
                            <Check size={16} />
                          </button>
                        </>
                      )}
                      
                      {isUserOnBreak && (
                        <button
                          onClick={() => handleMultiUserStatusChange(task, 'Started')}
                          className="flex items-center gap-1 bg-indigo-600 text-white px-2 py-1 rounded text-xs hover:bg-indigo-700 transition-colors"
                        >
                          <RotateCcw size={12} />
                          Resume
                        </button>
                      )}

                      <button
                        onClick={() => deleteTask(task.id)}
                        disabled={
                          (user.role !== 'Admin' && task.status !== 'Completed' && task.status !== 'Resolved' && task.status !== 'Not Started') ||
                          ((task.status === 'Completed' || task.status === 'Resolved') && user.role === 'Designer' && !isWithin48h)
                        }
                        className={cn(
                          "p-1.5 rounded transition-colors",
                          (user.role !== 'Admin' && ((task.status !== 'Completed' && task.status !== 'Resolved' && task.status !== 'Not Started') ||
                          ((task.status === 'Completed' || task.status === 'Resolved') && user.role === 'Designer' && !isWithin48h)))
                            ? "text-slate-200 dark:text-slate-700 cursor-not-allowed" 
                            : "text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                        )}
                        title={
                          user.role === 'Admin' 
                            ? "Delete Task" 
                            : (task.status === 'Completed' || task.status === 'Resolved') 
                              ? (user.role === 'Designer' && !isWithin48h ? "Only Admins/Leaders can delete completed tasks" : "Delete Completed Task") 
                              : task.status === 'Not Started' ? "Delete Task" : "Cannot delete active task"
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
                {/* Expandable Collaborator Summary Row */}
                <AnimatePresence>
                  {expandedSummary === task.id && (
                    <tr className="bg-slate-50/80 dark:bg-slate-800/40 border-l-4 border-l-indigo-600">
                      <td colSpan={13} className="p-6">
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden space-y-4"
                        >
                          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                            <h5 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                              <History size={16} className="text-indigo-600" />
                              Collaboration Summary & Work Effort
                            </h5>
                            <button onClick={() => setExpandedSummary(null)} className="text-slate-400 hover:text-slate-600 p-1">
                              <X size={16} />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                            {/* Primary Designer Card */}
                            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-indigo-200 dark:border-indigo-900/30 shadow-sm relative overflow-hidden group">
                              <div className="absolute top-0 right-0 p-1.5 bg-indigo-600 text-[8px] font-bold text-white uppercase tracking-widest rounded-bl-lg transform group-hover:scale-110 transition-transform">
                                Primary
                              </div>
                              <div className="flex items-center gap-3 mb-3">
                                <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold leading-none">
                                  {(users.find(u => u.id === task.assigneeId)?.fullName || 'D').charAt(0)}
                                </div>
                                <div>
                                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                                    {users.find(u => u.id === task.assigneeId)?.fullName || 'Primary Designer'}
                                  </p>
                                  <p className="text-[10px] text-slate-400">Lead Task Owner</p>
                                </div>
                              </div>
                              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Work Time</span>
                                <span className="text-sm font-mono font-bold text-slate-900 dark:text-white">{calculateDuration(task, 'work', task.assigneeId)}</span>
                              </div>
                            </div>

                            {/* Collaborator Cards */}
                            {(task.collaboratorIds || []).filter(id => id !== task.assigneeId).map(id => {
                              const summary = task.collaborationSummary?.[id];
                              const collab = taskCollaborators[task.id]?.find(c => c.designerId === id);
                              return (
                                <div key={id} className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm relative group">
                                  {(user.role === 'Admin' || user.role === 'Team Leader' || user.id === task.assigneeId) && (
                                    <button 
                                      onClick={() => removeCollaborator(task.id, id)}
                                      className="absolute top-2 right-2 text-slate-300 hover:text-red-500 p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                  <div className="flex items-center gap-3 mb-3">
                                    <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-400 font-bold leading-none">
                                      {(summary?.fullName || 'C').charAt(0)}
                                    </div>
                                    <div>
                                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                                        {summary?.fullName || 'Collaborator'}
                                      </p>
                                      <div className="flex items-center gap-2">
                                        <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold italic truncate">
                                          {summary?.reason || 'Collaborating'}
                                        </p>
                                        {summary?.creativeType && (
                                          <span className="text-[8px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 px-1 rounded border border-indigo-200 dark:border-indigo-800 font-bold truncate">
                                            {summary.creativeType}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Work Time</span>
                                    <span className="text-sm font-mono font-bold text-slate-900 dark:text-white">{calculateDuration(task, 'work', id)}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center justify-center p-3 bg-indigo-600/5 rounded-xl border border-indigo-600/20">
                            <div className="flex items-center gap-8">
                              <div className="text-center">
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Total Contributors</p>
                                <p className="text-xl font-bold text-indigo-600">{(task.collaboratorIds?.length || 0) + 1}</p>
                              </div>
                              <div className="w-px h-10 bg-slate-200 dark:bg-slate-700" />
                              <div className="text-center">
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Cumulative Effort</p>
                                <p className="text-xl font-bold text-indigo-600">
                                    {(() => {
                                      const primaryWork = task.totalWorkSeconds || 0;
                                      const collabSummary = task.collaborationSummary || {};
                                      const collabWork = Object.keys(collabSummary).reduce((acc, designerId) => {
                                        return acc + (collabSummary[designerId].totalWorkSeconds || 0);
                                      }, 0);
                                      const total = primaryWork + collabWork;
                                      const h = Math.floor(total / 3600);
                                      const m = Math.floor((total % 3600) / 60);
                                      return `${h}h ${m}m`;
                                    })()}
                                </p>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      </td>
                    </tr>
                  )}
                </AnimatePresence>
              </React.Fragment>
            );})}
          </tbody>
        </table>
                        
        {paginatedTasks.length === 0 && (
          <div className="p-8 text-center text-slate-500 dark:text-slate-400">
            No tasks found. Add a new task to get started.
          </div>
        )}
      </div>

      {sortedTasks.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 py-4 px-2 bg-slate-50/50 dark:bg-slate-800/30 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 uppercase">Rows per page:</span>
              <select
                value={itemsPerPage}
                onChange={(e) => setItemsPerPage(Number(e.target.value))}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                {[5, 10, 20, 50, 100].map(size => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </div>
            <p className="text-xs font-medium text-slate-500">
              Showing <span className="font-bold text-slate-900 dark:text-white">{(currentPage - 1) * itemsPerPage + 1}</span> to <span className="font-bold text-slate-900 dark:text-white">{Math.min(currentPage * itemsPerPage, sortedTasks.length)}</span> of <span className="font-bold text-slate-900 dark:text-white">{sortedTasks.length}</span> entries
            </p>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronDown className="rotate-90" size={18} />
            </button>
            
            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(p => {
                  if (totalPages <= 7) return true;
                  if (p === 1 || p === totalPages) return true;
                  return Math.abs(p - currentPage) <= 1;
                })
                .map((p, i, arr) => {
                  const showEllipsis = i > 0 && p - arr[i-1] > 1;
                  return (
                    <React.Fragment key={p}>
                      {showEllipsis && <span className="px-2 text-slate-400">...</span>}
                      <button
                        onClick={() => setCurrentPage(p)}
                        className={cn(
                          "w-8 h-8 rounded-lg text-xs font-bold transition-all",
                          currentPage === p
                            ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 scale-110"
                            : "text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-300"
                        )}
                      >
                        {p}
                      </button>
                    </React.Fragment>
                  );
                })}
            </div>

            <button
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
              className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      )}

      {/* Modals */}
      <ConfirmationModal 
        isOpen={deleteModal.isOpen}
        onClose={() => setDeleteModal(prev => ({ ...prev, isOpen: false }))}
        onConfirm={confirmDelete}
        title={deleteModal.title}
        message={deleteModal.message}
        confirmText="Delete"
        variant="danger"
      />
      <ConfirmationModal 
        isOpen={alertModal.isOpen}
        onClose={() => setAlertModal(prev => ({ ...prev, isOpen: false }))}
        onConfirm={() => {}}
        title={alertModal.title}
        message={alertModal.message}
        confirmText="OK"
        variant="info"
      />

      {/* Feedback Modal */}
      <AnimatePresence>
                {viewingFeedback && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => {
                        setViewingFeedback(null);
                        setFeedbackInput('');
                      }}
                      className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
                    />
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95, y: 20 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: 20 }}
                      className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
                    >
                      <div className="p-6 space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Bell className="text-red-500" size={20} />
                            Feedback Trail
                          </h3>
                          <div className="flex items-center gap-2">
                            <button onClick={() => {
                              setViewingFeedback(null);
                              setFeedbackInput('');
                            }} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                              <X size={20} />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                          {viewingFeedback.feedbackTrail && viewingFeedback.feedbackTrail.length > 0 ? (
                            viewingFeedback.feedbackTrail.sort((a, b) => b.createdAt - a.createdAt).map((entry) => (
                              <div 
                                key={entry.id}
                                className={cn(
                                  "p-4 rounded-xl border space-y-2 transition-all",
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
                          ) : viewingFeedback.feedback ? (
                            <div className="p-4 bg-red-50 dark:bg-red-900/10 border border-red-100 dark:border-red-900/20 rounded-xl">
                              <p className="text-sm text-slate-700 dark:text-slate-300 italic">
                                "{viewingFeedback.feedback.comment}"
                              </p>
                              <p className="text-[10px] text-slate-400 mt-2">
                                Requested on {format(viewingFeedback.feedback.createdAt, 'PPP p')}
                              </p>
                            </div>
                          ) : (
                            <div className="p-8 text-center text-slate-400 italic text-sm">
                              No feedback history yet.
                            </div>
                          )}
                        </div>

                        {(user.role === 'Admin' || user.role === 'Team Leader') && (
                          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                            <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
                              Give New Feedback (Change Request)
                            </label>
                            <textarea
                              value={feedbackInput}
                              onChange={(e) => setFeedbackInput(e.target.value)}
                              placeholder="Describe the changes needed..."
                              className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-transparent focus:border-red-500 rounded-xl px-4 py-3 text-sm transition-all dark:text-white min-h-[100px] resize-none"
                            />
                            <button
                              disabled={!feedbackInput.trim()}
                              onClick={() => {
                                onAddFeedback?.(viewingFeedback.id, feedbackInput.trim());
                                setViewingFeedback(null);
                                setFeedbackInput('');
                              }}
                              className="w-full bg-red-500 text-white py-3 rounded-xl text-sm font-bold hover:bg-red-600 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-red-500/20"
                            >
                              <Send size={18} />
                              Send Change Request
                            </button>
                          </div>
                        )}

                        {viewingFeedback.feedback?.status === 'pending' && !((user.role === 'Admin' || user.role === 'Team Leader')) && (
                          <div className="flex items-center gap-3 pt-2">
                            <button 
                              onClick={() => {
                                onFeedbackAction(viewingFeedback.id, 'accepted');
                                setViewingFeedback(null);
                              }}
                              className="flex-1 bg-indigo-600 text-white py-2.5 rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
                            >
                              <RotateCcw size={16} />
                              Accepted
                            </button>
                            <button 
                              onClick={() => {
                                onFeedbackAction(viewingFeedback.id, 'resolved');
                                setViewingFeedback(null);
                              }}
                              className="flex-1 bg-green-600 text-white py-2.5 rounded-xl text-sm font-bold hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
                            >
                              <CheckCircle2 size={16} />
                              Done
                            </button>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  </div>
                )}
      </AnimatePresence>

      <AddCollaboratorModal
        isOpen={!!collaboratorTask}
        onClose={() => {
          setCollaboratorTask(null);
          if (collaboratorTask) fetchTaskDetails(collaboratorTask.id);
        }}
        task={collaboratorTask!}
        users={users}
        currentUser={user}
      />

      <AnimatePresence>
        {uploadTask && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 dark:border-slate-800"
            >
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
                    <Upload size={20} />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white">Advanced Upload</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{uploadTask.projectDescription}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setUploadTask(null)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
                >
                  <X size={20} className="text-slate-400" />
                </button>
              </div>
              <div className="p-6">
                <AdvancedFileUpload 
                  task={uploadTask}
                  user={user}
                  existingFiles={taskFiles[uploadTask.id] || []}
                  onFileChange={() => fetchTaskDetails(uploadTask.id)}
                />
              </div>
              <div className="p-6 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button 
                  onClick={() => setUploadTask(null)}
                  className="px-6 py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold rounded-xl hover:opacity-90 transition-all"
                >
                  Done
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Change Type Selection Modal */}
      <AnimatePresence>
        {changeTypeModal.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 dark:border-slate-800 p-8"
            >
              <div className="text-center space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center text-amber-500 mx-auto">
                  <AlertCircle size={32} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Select Change Type</h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Please specify if this is an internal adjustment or a client request.</p>
                </div>
              </div>

              <div className="mt-8 space-y-3">
                <button 
                  onClick={() => handleConfirmChangeType('Internal')}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 transition-all group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-center text-slate-400 group-hover:text-indigo-600 transition-colors">
                      <LayoutGrid size={20} />
                    </div>
                    <div className="text-left">
                      <p className="font-bold text-slate-900 dark:text-white">Internal Change</p>
                      <p className="text-xs text-slate-500">Internal feedback or self-correction</p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-slate-300 group-hover:text-indigo-400" />
                </button>

                <button 
                  onClick={() => handleConfirmChangeType('Client')}
                  className="w-full flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 transition-all group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-center text-slate-400 group-hover:text-indigo-600 transition-colors">
                      <Building2 size={20} />
                    </div>
                    <div className="text-left">
                      <p className="font-bold text-slate-900 dark:text-white">Client Change</p>
                      <p className="text-xs text-slate-500">Requested directly by the client</p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-slate-300 group-hover:text-indigo-400" />
                </button>
              </div>

              <button 
                onClick={() => setChangeTypeModal({ isOpen: false, taskId: '' })}
                className="mt-6 w-full py-3 text-sm font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
              >
                Cancel
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <StatusLinkModal
        isOpen={statusLinkModal.isOpen}
        onClose={() => setStatusLinkModal({ ...statusLinkModal, isOpen: false })}
        status={statusLinkModal.status}
        onConfirm={(link) => {
          onStatusChange(statusLinkModal.taskId, statusLinkModal.status, link);
          setStatusLinkModal({ ...statusLinkModal, isOpen: false });
        }}
      />
    </div>
  );
}
