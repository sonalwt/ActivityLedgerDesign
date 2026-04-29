import React, { useState, useEffect, useMemo, useRef } from 'react';
import { LayoutDashboard, FileText, Users, Building2, BarChart3, Settings, LogOut, Menu, X, Briefcase, Loader2, Bell, RefreshCw, Shield, Folder } from 'lucide-react';
import { cn } from './lib/utils';
import { Task, CreativeType, TimeRange, Team, UserProfile, UserRole, Client, Notification, TaskStatus, Attendance, Project } from './types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { format } from 'date-fns';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  addDoc, 
  deleteDoc, 
  query, 
  where, 
  or,
  orderBy,
  limit,
  serverTimestamp,
  documentId,
  getDoc,
  getDocs,
  getDocsFromCache,
  setDoc,
  arrayUnion
} from 'firebase/firestore';

import Dashboard from './components/Dashboard';
import DesignLog from './components/DesignLog';
import Teams from './components/Teams';
import Clients from './components/Clients';
import Analytics from './components/Analytics';
import SettingsView from './components/Settings';
import Portfolio from './components/Portfolio';
import Projects from './components/Projects';
import Notifications from './components/Notifications';
import TagModeManagement from './components/TagModeManagement';
import Auth from './components/Auth';
import ErrorBoundary from './components/ErrorBoundary';

type View = 'dashboard' | 'log' | 'teams' | 'clients' | 'analytics' | 'settings' | 'portfolio' | 'notifications' | 'tagmode' | 'projects';
type Theme = 'light' | 'dark';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: string } | null>(null);
  const [view, setView] = useState<View>('dashboard');
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('design_log_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });
  
  const [tasks, setTasks] = useState<Task[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Forced Daily Logout Logic
  useEffect(() => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const lastSessionDate = localStorage.getItem('last_session_date');
    
    // If we have a stored date and it's not today, force logout to ask for credentials
    if (lastSessionDate && lastSessionDate !== today) {
      const performDailyLogout = async () => {
        try {
          if (auth.currentUser) {
            await updateDoc(doc(db, 'users', auth.currentUser.uid), { isLoggedIn: false });
            await signOut(auth);
            setUser(null);
          }
        } catch (err: any) {
          console.error('Error during daily logout:', err.message || String(err));
        }
      };
      performDailyLogout();
    }
    
    // Update the session date to today
    localStorage.setItem('last_session_date', today);
  }, []);

  const refreshData = async () => {
    if (!user || isRefreshing) return;
    setIsRefreshing(true);
    try {
      const teamsSnapshot = await getDocs(collection(db, 'teams'));
      setTeams(teamsSnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Team)));

      const clientsSnapshot = await getDocs(collection(db, 'clients'));
      setClients(clientsSnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Client)));

      if (user.role === 'Admin') {
        const usersSnapshot = await getDocs(query(collection(db, 'users'), limit(500)));
        setUsers(usersSnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as UserProfile)));

        const tasksSnapshot = await getDocs(query(collection(db, 'tasks'), orderBy('createdAt', 'desc'), limit(1000)));
        setTasks(tasksSnapshot.docs.map(doc => {
          const data = doc.data() as any;
          const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
          return { id: doc.id, ...data, createdAt } as Task;
        }));
      } else {
        // Fetch users the role is allowed to see
        const userFilters = [
          where('role', 'in', ['Admin', 'Team Leader', 'Designer']), // Designers should see other designers too
          where('isTagMode', '==', true)
        ];
        if (user.teamId) {
          userFilters.push(where('teamId', '==', user.teamId));
        }
        const usersSnapshot = await getDocs(query(collection(db, 'users'), or(...userFilters), limit(500)));
        const fetchedUsers = usersSnapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as UserProfile));
        
        // Ensure current user is always in the list even if not in a team yet
        const currentUserProfile = fetchedUsers.find(u => u.id === user.id);
        if (!currentUserProfile) {
          const myDoc = await getDoc(doc(db, 'users', user.id));
          if (myDoc.exists()) {
            fetchedUsers.push({ id: myDoc.id, ...myDoc.data() } as UserProfile);
          }
        }
        setUsers(fetchedUsers);

        // Fetch tasks the role is allowed to see (Multiple queries to bypass array-contains limit)
        const q1 = query(collection(db, 'tasks'), or(
          where('assigneeId', '==', user.id),
          where('creatorId', '==', user.id),
          ...(user.teamId ? [where('teamId', '==', user.teamId)] : [])
        ), limit(1000));
        
        const q2 = query(collection(db, 'tasks'), where('collaboratorIds', 'array-contains', user.id), limit(500));
        const q3 = query(collection(db, 'tasks'), where('pendingCollaboratorIds', 'array-contains', user.id), limit(500));
        const q4 = query(collection(db, 'tasks'), where('taggedDesignerIds', 'array-contains', user.id), limit(500));
        
        const [s1, s2, s3, s4] = await Promise.all([getDocs(q1), getDocs(q2), getDocs(q3), getDocs(q4)]);
        
        const tasksMap = new Map<string, Task>();
        [s1, s2, s3, s4].forEach(snap => {
          snap.docs.forEach(doc => {
            const data = doc.data() as any;
            const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
            tasksMap.set(doc.id, { id: doc.id, ...data, createdAt } as Task);
          });
        });
        
        setTasks(Array.from(tasksMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
      }
    } catch (err: any) {
      if (err.message.includes('Quota exceeded')) setQuotaExceeded(true);
    } finally {
      setIsRefreshing(false);
    }
  };

  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [selectedPortfolioTaskId, setSelectedPortfolioTaskId] = useState<string | null>(null);
  const [viewingDesignerId, setViewingDesignerId] = useState<string | null>(null);
  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(null);
  const shownNotifications = useRef<Set<string>>(new Set());

  const handleImageClick = (taskId: string) => {
    setSelectedPortfolioTaskId(taskId);
    setView('portfolio');
  };

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const userDoc = await getDoc(userRef);
          if (userDoc.exists()) {
            const userData = userDoc.data() as UserProfile;
            if (!userData.isLoggedIn) {
              await updateDoc(userRef, { isLoggedIn: true });
            }
            setUser({ id: userDoc.id, ...userData, isLoggedIn: true } as UserProfile);
          }
        } catch (err: any) {
          console.error('Error fetching user profile:', err.message || String(err));
        }
      } else {
        setUser(null);
      }
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Presence Heartbeat
  useEffect(() => {
    if (!user) return;
    
    const updatePresence = async () => {
      try {
        // Only update if the tab is visible to save quota
        if (document.visibilityState === 'visible') {
          await updateDoc(doc(db, 'users', user.id), {
            lastActive: Date.now()
          });
        }
      } catch (err: any) {
        console.error('Error updating presence:', err.message || String(err));
      }
    };

    updatePresence();
    const interval = setInterval(updatePresence, 120000); // Every 2 minutes
    return () => clearInterval(interval);
  }, [user?.id]);

  // Data Listeners
  useEffect(() => {
    if (!user) return;

    let tasksUnsubscribe = () => {};
    let notificationsUnsubscribe = () => {};
    let attendanceUnsubscribe = () => {};
    
    // Teams Listener
    const teamsUnsubscribe = onSnapshot(collection(db, 'teams'), (snapshot) => {
      setTeams(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Team)));
    }, (err: any) => {
      if (err.message.includes('Quota exceeded')) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.LIST, 'teams');
    });

    // Clients Listener
    const clientsUnsubscribe = onSnapshot(collection(db, 'clients'), (snapshot) => {
      setClients(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Client)));
    }, (err: any) => {
      if (err.message.includes('Quota exceeded')) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.LIST, 'clients');
    });

    // Projects Listener
    let projectsQuery: any = null;
    if (user.role === 'Admin') {
      projectsQuery = collection(db, 'projects');
    } else {
      const projectFilters = [
        where('creatorId', '==', user.id),
        where('collaboratorIds', 'array-contains', user.id)
      ];
      if (user.teamId) {
        projectFilters.push(where('teamId', '==', user.teamId));
      }
      projectsQuery = query(collection(db, 'projects'), or(...projectFilters));
    }

    const projectsUnsubscribe = onSnapshot(projectsQuery, (snapshot: any) => {
      setProjects(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as Project)));
    }, (err: any) => {
      if (err.message.includes('Quota exceeded')) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.LIST, 'projects');
    });

    // Users Listener (for assignment)
    let usersQuery: any = null;
    if (user.role === 'Admin') {
      usersQuery = query(collection(db, 'users'), orderBy('lastActive', 'desc'), limit(500));
    } else {
      // Designers and TLs need to see:
      // 1. Their own profile
      // 2. All Admins & TLs (for collaboration)
      // 3. Their own team members
      // 4. Tag mode users
      const userFilters = [
        where('role', 'in', ['Admin', 'Team Leader']),
        where('isTagMode', '==', true)
      ];
      if (user.teamId) {
        userFilters.push(where('teamId', '==', user.teamId));
      }
      usersQuery = query(collection(db, 'users'), or(...userFilters), limit(500));
    }
    
    let usersUnsubscribe = () => {};
    if (usersQuery) {
      usersUnsubscribe = onSnapshot(usersQuery, (snapshot: any) => {
        const updatedUsers = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) } as UserProfile));
        setUsers(updatedUsers);
        
        // Update current user profile if it's in the snapshot
        const currentUserProfile = updatedUsers.find(u => u.id === auth.currentUser?.uid);
        if (currentUserProfile) {
          setUser(currentUserProfile);
        }
      }, (err) => {
        if (err.message.includes('Quota exceeded')) setQuotaExceeded(true);
        handleFirestoreError(err, OperationType.LIST, 'users');
      });
    }

    // Tasks Listener (Role-based filtering)
    let tasksUnsubscribers: (() => void)[] = [];
    if (viewingDesignerId) {
      const q = query(collection(db, 'tasks'), where('assigneeId', '==', viewingDesignerId), orderBy('createdAt', 'desc'), limit(500));
      tasksUnsubscribers.push(onSnapshot(q, (snapshot) => {
        const fetched = snapshot.docs.map(doc => {
          const data = doc.data() as any;
          const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
          return { id: doc.id, ...data, createdAt } as Task;
        });
        setTasks(fetched);
      }, (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_viewing')));
    } else if (user.role === 'Admin') {
      const q = query(collection(db, 'tasks'), orderBy('createdAt', 'desc'), limit(1000));
      tasksUnsubscribers.push(onSnapshot(q, (snapshot) => {
        const fetched = snapshot.docs.map(doc => {
          const data = doc.data() as any;
          const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
          return { id: doc.id, ...data, createdAt } as Task;
        });
        setTasks(fetched);
      }, (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_admin')));
    } else {
      // For Designers and TLs: Multiple listeners merged to handle array-contains restrictions
      const taskMaps: Record<string, Map<string, Task>> = { q1: new Map(), q2: new Map(), q3: new Map(), q4: new Map() };
      
      const updateMergedTasks = () => {
        const finalMap = new Map<string, Task>();
        Object.values(taskMaps).forEach(map => {
          map.forEach((task, id) => finalMap.set(id, task));
        });
        const sorted = Array.from(finalMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setTasks(sorted);
      };

      const processSnapshot = (key: string, snapshot: any) => {
        const map = new Map<string, Task>();
        snapshot.docs.forEach((doc: any) => {
          const data = doc.data() as any;
          const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
          map.set(doc.id, { id: doc.id, ...data, createdAt } as Task);
        });
        taskMaps[key] = map;
        updateMergedTasks();
      };

      const q1 = query(collection(db, 'tasks'), or(
        where('assigneeId', '==', user.id),
        where('creatorId', '==', user.id),
        ...(user.teamId ? [where('teamId', '==', user.teamId)] : [])
      ), limit(1000));
      
      const q2 = query(collection(db, 'tasks'), where('collaboratorIds', 'array-contains', user.id), limit(500));
      const q3 = query(collection(db, 'tasks'), where('pendingCollaboratorIds', 'array-contains', user.id), limit(500));
      const q4 = query(collection(db, 'tasks'), where('taggedDesignerIds', 'array-contains', user.id), limit(500));

      tasksUnsubscribers.push(onSnapshot(q1, (snap) => processSnapshot('q1', snap), (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_q1')));
      tasksUnsubscribers.push(onSnapshot(q2, (snap) => processSnapshot('q2', snap), (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_q2')));
      tasksUnsubscribers.push(onSnapshot(q3, (snap) => processSnapshot('q3', snap), (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_q3')));
      tasksUnsubscribers.push(onSnapshot(q4, (snap) => processSnapshot('q4', snap), (err) => handleFirestoreError(err, OperationType.LIST, 'tasks_q4')));
    }

    // Notifications Listener
    notificationsUnsubscribe = () => {};
    let notificationsQuery: any = null;
    
    // Everyone only sees their own or their team's relevant notifications
    if (user.role === 'Admin') {
      notificationsQuery = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(500));
    } else {
      const filters = [
        where('toUserId', '==', user.id),
        where('fromUserId', '==', user.id)
      ];
      if (user.teamId && user.role === 'Team Leader') {
        filters.push(where('newTeamId', '==', user.teamId));
      }
      notificationsQuery = query(collection(db, 'notifications'), or(...filters), orderBy('createdAt', 'desc'), limit(500));
    }
    
    notificationsUnsubscribe = onSnapshot(notificationsQuery, (snapshot) => {
      const allNotifications = snapshot.docs.map(doc => {
        const data = doc.data() as any;
        const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
        return { id: doc.id, ...data, createdAt } as Notification;
      });
      
      // Everyone only sees notifications explicitly sent to them
      // ADMINS see universal notifications
      // Team Leaders see notifications for their team
      if (user.role === 'Admin') {
        setNotifications(allNotifications);
      } else if (user.role === 'Team Leader') {
        setNotifications(allNotifications.filter(n => 
          n.toUserId === user.id || 
          n.fromUserId === user.id ||
          (n.type === 'team_change_request' && n.newTeamId === user.teamId) ||
          (n.type === 'role_request' && user.role === 'Admin') // Admin check already handled above, but for completeness
        ));
      } else {
        // Designers only see their own
        setNotifications(allNotifications.filter(n => n.toUserId === user.id || n.fromUserId === user.id));
      }
    }, async (err) => {
      if (err.message.includes('Quota exceeded')) {
        setQuotaExceeded(true);
        try {
          const cacheSnapshot = await getDocsFromCache(notificationsQuery);
          setNotifications(cacheSnapshot.docs.map(doc => {
            const data = doc.data() as any;
            const createdAt = data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt;
            return { id: doc.id, ...data, createdAt } as Notification;
          }));
        } catch (cacheErr) {
          handleFirestoreError(err, OperationType.LIST, 'notifications');
        }
      } else {
        handleFirestoreError(err, OperationType.LIST, 'notifications');
      }
    });

    // Attendance Listener
    if (user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER) {
      const q = query(collection(db, 'attendance'), orderBy('date', 'desc'), limit(1000));
      attendanceUnsubscribe = onSnapshot(q, (snapshot) => {
        setAttendance(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Attendance)));
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'attendance');
      });
    }

    return () => {
      teamsUnsubscribe();
      clientsUnsubscribe();
      projectsUnsubscribe();
      usersUnsubscribe();
      tasksUnsubscribers.forEach(unsub => unsub());
      notificationsUnsubscribe();
      attendanceUnsubscribe();
    };
  }, [user?.id, user?.role, user?.teamId, viewingDesignerId]);

  // AI Predictive Alerts & Auto Tag Mode Automation
  // Automatic Attendance Logic
  useEffect(() => {
    if (!user || (user.role !== UserRole.DESIGNER && user.role !== UserRole.TEAM_LEADER)) return;

    const checkAttendance = async () => {
      const now = new Date();
      const today = format(now, 'yyyy-MM-dd');
      const attendanceId = `${user.id}_${today}`;
      const attendanceRef = doc(db, 'attendance', attendanceId);
      
      try {
        const snap = await getDoc(attendanceRef);
        // If no attendance record exists for today yet
        if (!snap.exists()) {
          const hour = now.getHours();
          // After 3 PM (15:00) login is half day
          const status = hour >= 15 ? 'half-day' : 'present';
          
          await setDoc(attendanceRef, {
            userId: user.id,
            userName: user.fullName,
            date: today,
            status: status,
            loginTime: now.getTime(),
            role: user.role,
            teamId: user.teamId || null
          });
        }
      } catch (err: any) {
        console.error('Error checking attendance:', err.message || String(err));
      }
    };

    checkAttendance();
  }, [user?.id, user?.role, user?.teamId]);

  useEffect(() => {
    localStorage.setItem('design_log_theme', theme);
    const root = window.document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  // Toast Notification Monitor
  useEffect(() => {
    if (notifications.length === 0) return;
    
    const unreadNotifications = notifications.filter(n => 
      (n.status === 'unread' || n.status === 'pending') && 
      !shownNotifications.current.has(n.id)
    );
    if (unreadNotifications.length === 0) return;

    // Get the most recent one
    const latest = unreadNotifications.sort((a, b) => {
      const timeA = (a.createdAt as any)?.toMillis ? (a.createdAt as any).toMillis() : a.createdAt;
      const timeB = (b.createdAt as any)?.toMillis ? (b.createdAt as any).toMillis() : b.createdAt;
      return timeB - timeA;
    })[0];
    
    // Only show toast if it's very recent (within last 10 seconds)
    const latestTime = (latest.createdAt as any)?.toMillis ? (latest.createdAt as any).toMillis() : latest.createdAt;
    if (Date.now() - latestTime < 10000) {
      shownNotifications.current.add(latest.id);
      let message = '';
      switch (latest.type) {
        case 'team_switched':
          message = latest.message || `${latest.fromUserName} switched teams.`;
          break;
        case 'team_change_request':
          message = latest.message || `${latest.fromUserName} requested a team change.`;
          break;
        case 'role_request':
          message = latest.message || `${latest.fromUserName} requested a role change.`;
          break;
        case 'feedback_given':
          message = `New feedback on ${latest.taskName}.`;
          break;
        case 'tag_mode_activated':
          message = latest.message || `${latest.fromUserName} is now on Tag Mode.`;
          break;
        case 'long_task_duration':
          message = latest.message || `A task has been running for a long time.`;
          break;
        default:
          message = latest.message || 'You have a new notification.';
      }
      
      setToast({ message, type: latest.type });
      const timer = setTimeout(() => setToast(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notifications]);

  // Task Duration Monitor
  useEffect(() => {
    if (!user || tasks.length === 0) return;

    const checkDurations = async () => {
      const now = Date.now();

      for (const task of tasks) {
        if (task.status !== 'Started' || !task.activeEntryStartTime) continue;

        const startTime = (task.activeEntryStartTime as any).toMillis ? (task.activeEntryStartTime as any).toMillis() : task.activeEntryStartTime;
        const currentSessionSeconds = Math.floor((now - startTime) / 1000);
        const totalWorkSeconds = (task.totalWorkSeconds || 0) + currentSessionSeconds;
        
        const currentHour = Math.floor(totalWorkSeconds / 3600);
        const lastNotifiedHour = task.lastNotifiedHour || (task.notifiedOneHour ? 1 : 0);

        if (currentHour > 0 && currentHour > lastNotifiedHour) {
          try {
            // Mark as notified first to prevent duplicate notifications
            await updateDoc(doc(db, 'tasks', task.id), { 
              lastNotifiedHour: currentHour,
              notifiedOneHour: true // Keep for backward compatibility
            });

            const assignee = users.find(u => u.id === task.assigneeId);
            if (!assignee) continue;

            const durationText = currentHour === 1 ? 'an hour' : `${currentHour} hours`;

            if (assignee.role === UserRole.DESIGNER) {
              // Notify Team Leader and Admin
              const teamLeaders = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === assignee.teamId);
              const admins = users.filter(u => u.role === UserRole.ADMIN);
              
              const recipients = new Set<string>();
              teamLeaders.forEach(tl => recipients.add(tl.id));
              admins.forEach(admin => recipients.add(admin.id));

              for (const recipientId of recipients) {
                await addDoc(collection(db, 'notifications'), {
                  type: 'long_task_duration',
                  fromUserId: assignee.id,
                  fromUserName: assignee.fullName,
                  toUserId: recipientId,
                  taskId: task.id,
                  taskName: task.projectDescription,
                  message: `Designer ${assignee.fullName} has been working on task "${task.projectDescription}" for ${durationText}.`,
                  status: 'unread',
                  createdAt: now
                });
              }
            } else if (assignee.role === UserRole.TEAM_LEADER) {
              // Notify Admin
              const admins = users.filter(u => u.role === UserRole.ADMIN);
              for (const admin of admins) {
                await addDoc(collection(db, 'notifications'), {
                  type: 'long_task_duration',
                  fromUserId: assignee.id,
                  fromUserName: assignee.fullName,
                  toUserId: admin.id,
                  taskId: task.id,
                  taskName: task.projectDescription,
                  message: `Team Leader ${assignee.fullName} has been working on task "${task.projectDescription}" for ${durationText}.`,
                  status: 'unread',
                  createdAt: now
                });
              }
            }
          } catch (err: any) {
            console.error('Error sending duration notification:', err.message || String(err));
          }
        }
      }
    };

    const interval = setInterval(checkDurations, 60000); // Check every minute
    return () => clearInterval(interval);
  }, [user, tasks, users]);

  const handleStatusChange = async (id: string, newStatus: TaskStatus, openFileLink?: string) => {
    const task = tasks.find(t => t.id === id);
    if (!task || !user) return;

    try {
      const now = Date.now();
      const taskRef = doc(db, 'tasks', id);
      const updates: any = { status: newStatus };

      if (openFileLink) {
        updates.openFileLink = openFileLink;
      }

      if (newStatus === 'Completed' || newStatus === 'Resolved') {
        updates.completedAt = now;
      }

      // Update project activity
      if (task.projectId) {
        await updateDoc(doc(db, 'projects', task.projectId), {
          updatedAt: now
        });
      }

      // Close active entry if any
      if (task.activeEntryId) {
        const entryRef = doc(db, 'tasks', id, 'time_entries', task.activeEntryId);
        const entrySnap = await getDoc(entryRef);
        if (entrySnap.exists()) {
          const entryData = entrySnap.data();
          const startTime = entryData.startTime?.toMillis ? entryData.startTime.toMillis() : (entryData.startTime || now);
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
        updates.activeEntryId = null;
      }

      // Start new entry if needed
      if (newStatus === 'Started' || newStatus === 'Break') {
        const type = newStatus === 'Break' ? 'break' : 'work';
        const newEntryRef = await addDoc(collection(db, 'tasks', id, 'time_entries'), {
          userId: user.id,
          type,
          startTime: serverTimestamp(),
          taskId: id
        });
        updates.activeEntryId = newEntryRef.id;
        updates.activeEntryStartTime = serverTimestamp();
      } else {
        updates.activeEntryStartTime = null;
      }

      await updateDoc(taskRef, updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${id}`);
    }
  };

  const handleAddFeedback = async (taskId: string, comment: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !user) return;

    try {
      const feedbackEntry = {
        id: Math.random().toString(36).substr(2, 9),
        comment,
        status: 'pending' as const,
        createdAt: Date.now(),
        fromUserId: user.id,
        fromUserName: user.fullName
      };

      await updateDoc(doc(db, 'tasks', taskId), {
        feedback: {
          comment,
          status: 'pending',
          createdAt: Date.now()
        },
        feedbackTrail: arrayUnion(feedbackEntry)
      });

      // Update project activity
      if (task.projectId) {
        await updateDoc(doc(db, 'projects', task.projectId), {
          updatedAt: Date.now()
        });
      }

      // Notify Designer
      if (task.assigneeId) {
        await addDoc(collection(db, 'notifications'), {
          type: 'feedback_given',
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: task.assigneeId,
          taskId: task.id,
          taskName: task.projectDescription,
          message: comment,
          status: 'unread',
          createdAt: Date.now()
        });
      }

      // Notify Team Leader of the designer
      const teamLeaders = users.filter(u => u.role === 'Team Leader' && u.teamId === task.teamId);
      
      // Also notify all Admins (Universal Oversight)
      const admins = users.filter(u => u.role === 'Admin');
      
      const combinedRecipients = [...teamLeaders, ...admins];
      const uniqueRecipients = Array.from(new Set(combinedRecipients.map(r => r.id)))
        .map(id => combinedRecipients.find(r => r.id === id))
        .filter(r => r && r.id !== user.id && r.id !== task.assigneeId);

      for (const recipient of uniqueRecipients) {
        if (!recipient) continue;
        await addDoc(collection(db, 'notifications'), {
          type: 'feedback_given',
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: recipient.id,
          taskId: task.id,
          taskName: task.projectDescription,
          message: comment,
          status: 'unread',
          createdAt: Date.now()
        });
      }

      // If user is a designer or TL and hence has restricted user list, 
      // we might need to query for non-team admins if universal notification is strictly required.
      // However, for feedback, team-level + admin presence is usually enough unless Admins are outside the team.
      // Given the prompt "universal notification of all", we'll ensure even restricted users query for admins.
      if (user.role !== 'Admin') {
        const adminQuery = query(collection(db, 'users'), where('role', '==', 'Admin'));
        const adminSnapshot = await getDocs(adminQuery);
        for (const adminDoc of adminSnapshot.docs) {
          // Skip if already notified (in uniqueRecipients or is the user)
          if (adminDoc.id === user.id || uniqueRecipients.some(r => r?.id === adminDoc.id)) continue;
          
          await addDoc(collection(db, 'notifications'), {
            type: 'feedback_given',
            fromUserId: user.id,
            fromUserName: user.fullName,
            toUserId: adminDoc.id,
            taskId: task.id,
            taskName: task.projectDescription,
            message: comment,
            status: 'unread',
            createdAt: Date.now()
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleFeedbackAction = async (taskId: string, action: 'accepted' | 'resolved') => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !user) return;

    const newStatus: TaskStatus = action === 'accepted' ? 'Started' : 'Resolved';
    try {
      const updatedTrail = (task.feedbackTrail || []).map(entry => {
        if (entry.status === 'pending') {
          return { ...entry, status: action };
        }
        return entry;
      });

      const updates: any = {
        status: newStatus,
        'feedback.status': action,
        feedbackTrail: updatedTrail
      };
      
      if (newStatus === 'Resolved') {
        updates.completedAt = Date.now();
      }

      await updateDoc(doc(db, 'tasks', taskId), updates);

      // Update project activity
      if (task.projectId) {
        await updateDoc(doc(db, 'projects', task.projectId), {
          updatedAt: Date.now()
        });
      }

      // Notify Admin and Team Leader when designer takes action
      const admins = users.filter(u => u.role === 'Admin');
      const teamLeaders = users.filter(u => u.role === 'Team Leader' && u.teamId === task.teamId);
      const recipients = [...admins, ...teamLeaders];

      const recipientIds = new Set(recipients.map(r => r.id));
      
      // If user is not admin, we might be missing some admins in the state
      if (user.role !== 'Admin') {
        const adminQuery = query(collection(db, 'users'), where('role', '==', 'Admin'));
        const adminSnapshot = await getDocs(adminQuery);
        adminSnapshot.docs.forEach(d => recipientIds.add(d.id));
      }

      for (const recipientId of recipientIds) {
        if (recipientId === user.id) continue;
        await addDoc(collection(db, 'notifications'), {
          type: action === 'accepted' ? 'feedback_accepted' : 'feedback_resolved',
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: recipientId,
          taskId: task.id,
          taskName: task.projectDescription,
          status: 'unread',
          createdAt: Date.now()
        });
      }

      if (action === 'accepted') {
        // Switch to Design Log view
        setView('log');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleToggleFavourite = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        isFavourite: !task.isFavourite
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleLogout = async () => {
    try {
      if (user) {
        await updateDoc(doc(db, 'users', user.id), { isLoggedIn: false });
      }
      await signOut(auth);
    } catch (err: any) {
      console.error('Logout error:', err.message || String(err));
    }
  };

  const loggedInUsers = useMemo(() => {
    if (!user) return [];
    
    let filtered = users.filter(u => u.isLoggedIn === true);
    
    if (user.role === 'Admin') {
      // Admins see everyone except themselves
      return filtered.filter(u => u.id !== user.id);
    } else {
      // Team Leaders and Designers see everyone in their team except themselves
      return filtered.filter(u => u.id !== user.id && u.teamId === user.teamId);
    }
  }, [users, user]);

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="animate-spin text-indigo-600" size={48} />
      </div>
    );
  }

  if (!user) {
    return <Auth onAuthComplete={setUser} />;
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'projects', label: 'Projects', icon: Folder, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'log', label: 'Design Log', icon: FileText, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'teams', label: 'Teams', icon: Users, roles: ['Admin', 'Team Leader'] },
    { id: 'clients', label: 'Clients', icon: Building2, roles: ['Admin', 'Team Leader'] },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'portfolio', label: 'Portfolio', icon: Briefcase, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'tagmode', label: 'Tag Mode', icon: Shield, roles: ['Admin', 'Team Leader', 'Designer'] },
    { id: 'notifications', label: 'Notifications', icon: Bell, roles: ['Admin', 'Team Leader', 'Designer'], badge: notifications.filter(n => n.status === 'pending' || n.status === 'unread').length },
  ];

  const filteredNavItems = navItems.filter(item => item.roles.includes(user.role));

  return (
    <ErrorBoundary>
      <div className="flex h-screen bg-white dark:bg-slate-950 overflow-hidden font-sans">
        {/* Sidebar */}
        <aside className={cn(
          "bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-300 flex flex-col",
          isSidebarOpen ? "w-64" : "w-20"
        )}>
          <div className="p-6 flex items-center gap-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-xl shrink-0">
              DL
            </div>
            {isSidebarOpen && (
              <div className="flex flex-col">
                <span className="font-bold text-slate-900 dark:text-white leading-tight">Design</span>
                <span className="font-bold text-slate-900 dark:text-white leading-tight">Log</span>
              </div>
            )}
          </div>

          <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
            <p className={cn(
              "text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-4 px-2",
              !isSidebarOpen && "text-center"
            )}>
              {isSidebarOpen ? 'Menu' : '•••'}
            </p>
            {filteredNavItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setView(item.id as View)}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group",
                  view === item.id 
                    ? "bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-none" 
                    : "text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400"
                )}
              >
                <div className="relative shrink-0">
                  <item.icon size={22} className={cn(
                    view === item.id ? "text-white" : "text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400"
                  )} />
                  {item.badge && item.badge > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold flex items-center justify-center rounded-full border-2 border-white dark:border-slate-900">
                      {item.badge}
                    </span>
                  )}
                </div>
                {isSidebarOpen && <span className="font-medium flex-1">{item.label}</span>}
              </button>
            ))}

            {/* Logged In Users Section */}
            {isSidebarOpen && (
              <div className="mt-8 px-2">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                    Logged In ({loggedInUsers.length})
                  </p>
                  <button 
                    onClick={refreshData}
                    disabled={isRefreshing}
                    className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded text-slate-400 hover:text-indigo-600 transition-colors disabled:opacity-50"
                    title="Refresh Data"
                  >
                    <RefreshCw size={12} className={cn(isRefreshing && "animate-spin")} />
                  </button>
                </div>
                <div className="space-y-3 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                  {loggedInUsers.map((u) => (
                    <div key={u.id} className="flex items-center gap-2 group/user">
                      <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-[10px] shrink-0 border border-slate-200 dark:border-slate-700">
                        {u.fullName.charAt(0)}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                          {u.fullName}
                        </span>
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-tighter">
                          {u.role === 'Team Leader' ? 'TL' : u.role}
                        </span>
                      </div>
                    </div>
                  ))}
                  {loggedInUsers.length === 0 && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-600 italic">No others online</p>
                  )}
                </div>
              </div>
            )}

            {/* Tag Mode Designers Section */}
            {isSidebarOpen && (
              <div className="mt-8 px-2">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest flex items-center gap-2">
                    <Shield size={12} />
                    Tag Mode ({users.filter(u => u.isTagMode && u.id !== user.id).length})
                  </p>
                </div>
                <div className="space-y-3 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                  {users.filter(u => u.isTagMode && u.id !== user.id).map((u) => (
                    <button 
                      key={u.id} 
                      onClick={() => {
                        setViewingDesignerId(viewingDesignerId === u.id ? null : u.id);
                        setView('log');
                      }}
                      className={cn(
                        "w-full flex items-center gap-2 p-2 rounded-lg transition-all text-left group/tag",
                        viewingDesignerId === u.id 
                          ? "bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-900/30" 
                          : "hover:bg-slate-50 dark:hover:bg-slate-800 border border-transparent"
                      )}
                    >
                      <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-[10px] shrink-0">
                        {u.fullName.charAt(0)}
                      </div>
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                          {u.fullName}
                        </span>
                        <span className="text-[9px] font-bold text-indigo-500 uppercase tracking-tighter">
                          {viewingDesignerId === u.id ? 'Viewing Log' : 'Click to view log'}
                        </span>
                      </div>
                    </button>
                  ))}
                  {users.filter(u => u.isTagMode && u.id !== user.id).length === 0 && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-600 italic">No one in Tag Mode</p>
                  )}
                </div>
              </div>
            )}
          </nav>

          <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <button 
              onClick={() => setView('settings')}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200",
                view === 'settings' 
                  ? "bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-none" 
                  : "text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400"
              )}
            >
              <Settings size={22} className={cn(
                "shrink-0",
                view === 'settings' ? "text-white" : "text-slate-400 group-hover:text-indigo-600"
              )} />
              {isSidebarOpen && <span className="font-medium">Settings</span>}
            </button>
            <button 
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-red-600 transition-all duration-200"
            >
              <LogOut size={22} className="text-slate-400" />
              {isSidebarOpen && <span className="font-medium">Log out</span>}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-950">
          {quotaExceeded && (
            <div className="bg-amber-500 text-white px-4 py-2 text-center text-sm font-bold animate-in slide-in-from-top duration-500">
              ⚠️ Firestore Daily Quota Exceeded. Some data may not be up to date. Quota resets daily at midnight US Pacific Time.
            </div>
          )}
          {/* Toast Notification */}
          {toast && (
            <div className="fixed top-6 right-6 z-[100] animate-in fade-in slide-in-from-top-4 duration-300">
              <div className="bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/50 shadow-2xl rounded-2xl p-4 flex items-center gap-4 min-w-[300px]">
                <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Bell size={20} />
                </div>
                <div className="flex-1">
                  <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-0.5">New Notification</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{toast.message}</p>
                </div>
                <button 
                  onClick={() => setToast(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          )}

          <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-6 shrink-0">
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-slate-500 dark:text-slate-400 transition-colors"
            >
              {isSidebarOpen ? <Menu size={20} /> : <X size={20} />}
            </button>
            
            <div className="flex items-center gap-4">
              <div className="flex flex-col items-end mr-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">{user.fullName}</span>
                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">{user.role}</span>
              </div>
              <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold text-xs shadow-sm overflow-hidden">
                {user.fullName.charAt(0)}
              </div>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto">
            {view === 'dashboard' && <Dashboard tasks={tasks} teams={teams} users={users} user={user} clients={clients} attendance={attendance} onImageClick={handleImageClick} />}
            {view === 'log' && (
              <DesignLog 
                tasks={tasks} 
                setTasks={() => {}} // Now handled via Firestore
                teams={teams} 
                clients={clients} 
                projects={projects}
                onStatusChange={handleStatusChange} 
                onAddFeedback={handleAddFeedback}
                onFeedbackAction={handleFeedbackAction} 
                onToggleFavourite={handleToggleFavourite} 
                onImageClick={handleImageClick}
                user={user}
                users={users}
                viewingDesignerId={viewingDesignerId}
                onClearViewingDesigner={() => setViewingDesignerId(null)}
                highlightTaskId={highlightTaskId}
                onClearHighlightTask={() => setHighlightTaskId(null)}
              />
            )}
            {view === 'teams' && <Teams teams={teams} user={user} users={users} />}
            {view === 'clients' && <Clients teams={teams} user={user} clients={clients} users={users} />}
            {view === 'projects' && (
              <Projects 
                user={user} 
                clients={clients} 
                users={users} 
                tasks={tasks} 
                projects={projects}
                teams={teams}
                setTasks={setTasks}
                onStatusChange={handleStatusChange}
                onAddFeedback={handleAddFeedback}
                onFeedbackAction={handleFeedbackAction}
                onToggleFavourite={handleToggleFavourite}
                onImageClick={handleImageClick}
              />
            )}
            {view === 'analytics' && <Analytics tasks={tasks} teams={teams} users={users} clients={clients} projects={projects} attendance={attendance} />}
            {view === 'portfolio' && (
              <Portfolio 
                tasks={tasks} 
                teams={teams}
                users={users}
                user={user}
                clients={clients}
                projects={projects}
                onStatusChange={handleStatusChange} 
                onAddFeedback={handleAddFeedback} 
                onFeedbackAction={handleFeedbackAction} 
                onToggleFavourite={handleToggleFavourite} 
                initialTaskId={selectedPortfolioTaskId}
                onClearInitialTask={() => setSelectedPortfolioTaskId(null)}
              />
            )}
            {view === 'tagmode' && <TagModeManagement user={user} users={users} />}
            {view === 'notifications' && (
              <Notifications 
                notifications={notifications}
                teams={teams}
                users={users}
                currentUser={user}
                onNotificationClick={(n) => {
                  if (n.type === 'feedback_given' || n.type === 'feedback_accepted' || n.type === 'feedback_resolved') {
                    if (n.taskId) {
                      setSelectedPortfolioTaskId(n.taskId);
                    }
                    setView('portfolio');
                  } else if (n.type === 'collaboration_request' || n.type === 'collaboration_accepted') {
                    if (n.taskId) {
                      setHighlightTaskId(n.taskId);
                    }
                    setView('log');
                  } else if (n.type === 'tag_mode_activated') {
                    setViewingDesignerId(n.fromUserId);
                    setView('log');
                  } else if (n.type === 'long_task_duration') {
                    setViewingDesignerId(n.fromUserId);
                    setHighlightTaskId(n.taskId);
                    setView('log');
                  }
                }}
              />
            )}
            {view === 'settings' && <SettingsView theme={theme} setTheme={setTheme} user={user} teams={teams} users={users} />}
          </div>
        </main>
      </div>
    </ErrorBoundary>
  );
}
