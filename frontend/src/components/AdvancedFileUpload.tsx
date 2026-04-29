import React, { useState, useRef } from 'react';
import { Upload, X, FileText, Link, ImageIcon, Plus, Loader2, ExternalLink, Trash2 } from 'lucide-react';
import { Task, TaskFile, UserProfile, UserRole } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, addDoc, doc, updateDoc, deleteDoc, getDocs, query, where, increment, deleteField } from 'firebase/firestore';
import { cn } from '../lib/utils';

interface AdvancedFileUploadProps {
  task: Task;
  user: UserProfile;
  existingFiles: TaskFile[];
  onFileChange: () => void;
}

export default function AdvancedFileUpload({ task, user, existingFiles, onFileChange }: AdvancedFileUploadProps) {
  const [activeTab, setActiveTab] = useState<'image' | 'pdf' | 'link'>('image');
  const [linkUrl, setLinkUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [editingDimensions, setEditingDimensions] = useState<Record<string, string>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const extractDimensions = (fileName: string) => {
    const match = fileName.match(/(\d{2,5})x(\d{2,5})/i);
    return match ? match[0].toLowerCase() : '';
  };

  const images = existingFiles.filter(f => f.fileType === 'image');
  const pdfs = existingFiles.filter(f => f.fileType === 'pdf');
  const links = existingFiles.filter(f => f.fileType === 'link');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'pdf') => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length === 0) return;

    // Validation
    if (type === 'image' && (images.length + files.length) > 50) { // Increased limit for carousel/reels
      alert('Maximum 50 images allowed.');
      return;
    }
    if (type === 'pdf' && (pdfs.length + files.length) > 1) {
      alert('Maximum 1 PDF allowed.');
      return;
    }

    setUploading(true);
    let uploadedCount = 0;
    try {
      for (const file of files) {
        const base64 = await readFileAsBase64(file);
        const dimension = extractDimensions(file.name);
        
        const fileData: Omit<TaskFile, 'id'> = {
          taskId: task.id,
          fileType: type,
          fileUrl: base64,
          fileName: file.name,
          dimensions: dimension,
          uploadedBy: user.id,
          uploadedByName: user.fullName,
          uploadedAt: Date.now()
        };

        await addDoc(collection(db, 'tasks', task.id, 'files'), fileData);
        uploadedCount++;

        // Update main imageUrl if it's the first image ever for this task
        if (type === 'image' && !task.imageUrl && uploadedCount === 1) {
          await updateDoc(doc(db, 'tasks', task.id), { 
            imageUrl: base64, 
            imageUploadedAt: Date.now() 
          });
        }
      }

      await updateDoc(doc(db, 'tasks', task.id), { 
        fileCount: increment(uploadedCount)
      });

      // --- Notifications ---
      const recipients = new Set<string>();
      
      // 1. Task Owner/Primary Designer (if not uploader)
      if (task.assigneeId && task.assigneeId !== user.id) {
        recipients.add(task.assigneeId);
      }

      // 2. All collaborators (if not uploader)
      if (task.collaboratorIds) {
        task.collaboratorIds.forEach(id => {
          if (id !== user.id) recipients.add(id);
        });
      }

      for (const recipientId of recipients) {
        await addDoc(collection(db, 'notifications'), {
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: recipientId,
          taskId: task.id,
          taskName: task.projectDescription,
          type: 'feedback_given',
          message: `${user.fullName} uploaded ${uploadedCount} new ${type}${uploadedCount > 1 ? 's' : ''} to "${task.projectDescription}".`,
          status: 'unread',
          createdAt: Date.now()
        });
      }
      
      onFileChange();
    } catch (err) {
      console.error('Upload error:', err);
      alert('Failed to upload files. Some might be too large.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddLink = async () => {
    if (!linkUrl) return;
    setUploading(true);
    try {
      const fileData: Omit<TaskFile, 'id'> = {
        taskId: task.id,
        fileType: 'link',
        fileUrl: linkUrl,
        fileName: 'External Link',
        uploadedBy: user.id,
        uploadedByName: user.fullName,
        uploadedAt: Date.now()
      };

      await addDoc(collection(db, 'tasks', task.id, 'files'), fileData);
      await updateDoc(doc(db, 'tasks', task.id), { fileCount: increment(1) });

      // --- Notifications ---
      const recipients = new Set<string>();
      
      // 1. Task Owner/Primary Designer (if not uploader)
      if (task.assigneeId && task.assigneeId !== user.id) {
        recipients.add(task.assigneeId);
      }

      // 2. All collaborators (if not uploader)
      if (task.collaboratorIds) {
        task.collaboratorIds.forEach(id => {
          if (id !== user.id) recipients.add(id);
        });
      }

      for (const recipientId of recipients) {
        await addDoc(collection(db, 'notifications'), {
          fromUserId: user.id,
          fromUserName: user.fullName,
          toUserId: recipientId,
          taskId: task.id,
          taskName: task.projectDescription,
          type: 'feedback_given',
          message: `${user.fullName} added a new link to "${task.projectDescription}".`,
          status: 'unread',
          createdAt: Date.now()
        });
      }
      
      setLinkUrl('');
      onFileChange();
    } catch (err) {
      console.error('Link error:', err);
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteFile = async (file: TaskFile) => {
    if (deleteConfirmId !== file.id) {
      setDeleteConfirmId(file.id);
      // Auto reset after 3 seconds
      setTimeout(() => setDeleteConfirmId(null), 3000);
      return;
    }

    setUploading(true);
    setDeleteConfirmId(null);
    try {
      const fileRef = doc(db, 'tasks', task.id, 'files', file.id);
      await deleteDoc(fileRef);
      
      const taskRef = doc(db, 'tasks', task.id);
      const updates: any = { 
        fileCount: increment(-1)
      };

      // Clear main imageUrl if this was the last corresponding image
      if (file.fileUrl === task.imageUrl) {
        updates.imageUrl = '';
        updates.imageUploadedAt = deleteField();
      }

      await updateDoc(taskRef, updates);
      onFileChange();
    } catch (err) {
      console.error('Delete error:', err);
      // Silently handle if document already gone, otherwise show toast-like error
      if ((err as any).code !== 'not-found') {
        handleFirestoreError(err, OperationType.DELETE, `tasks/${task.id}/files/${file.id}`);
      }
    } finally {
      setUploading(false);
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        // Compress if image
        if (file.type.startsWith('image/')) {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 800; // Slightly smaller to stay well within 1MB base64 limit
            const MAX_HEIGHT = 800;
            let width = img.width;
            let height = img.height;
            if (width > height) {
              if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
            } else {
              if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
            }
            canvas.width = width; canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.5)); // Lower quality for safer document size
          };
          img.onerror = () => {
            reject(new Error('Failed to load image for processing'));
          };
          img.src = reader.result as string;
        } else {
          resolve(reader.result as string);
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const updateDimensions = async (fileId: string, dimensions: string) => {
    try {
      await updateDoc(doc(db, 'tasks', task.id, 'files', fileId), { dimensions });
      onFileChange();
    } catch (err) {
      console.error('Update dimensions error:', err);
    }
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-800/20 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
          Upload Creative Files
        </h4>
        <div className="flex gap-1 p-1 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
          <button 
            onClick={() => setActiveTab('image')}
            className={cn("p-1.5 rounded-md transition-all", activeTab === 'image' ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-600")}
            title="Upload Images"
          >
            <ImageIcon size={14} />
          </button>
          <button 
            onClick={() => setActiveTab('pdf')}
            className={cn("p-1.5 rounded-md transition-all", activeTab === 'pdf' ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-600")}
            title="Upload PDF"
          >
            <FileText size={14} />
          </button>
          <button 
            onClick={() => setActiveTab('link')}
            className={cn("p-1.5 rounded-md transition-all", activeTab === 'link' ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-600")}
            title="Add File Link"
          >
            <Link size={14} />
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {activeTab === 'link' ? (
          <div className="flex gap-2">
            <input 
              type="url"
              placeholder="Paste Google Drive, Figma, Dropbox link..."
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500/20"
            />
            <button 
              onClick={handleAddLink}
              disabled={!linkUrl || uploading}
              className="bg-indigo-600 text-white px-4 py-2 rounded-xl text-sm font-bold shadow-lg shadow-indigo-500/20 disabled:opacity-50"
            >
              Add
            </button>
          </div>
        ) : (
          <div 
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-indigo-500/50 hover:bg-indigo-50/10 transition-all group"
          >
            {uploading ? (
              <Loader2 className="animate-spin text-indigo-600" size={24} />
            ) : (
              <Upload className="text-slate-400 group-hover:text-indigo-600 transition-colors" size={24} />
            )}
            <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
              Click to upload {activeTab.toUpperCase()}
            </p>
            <p className="text-[10px] text-slate-400">
              {activeTab === 'image' ? 'Multiple images allowed (up to 50)' : 'Single PDF only'}
            </p>
            {task.creativeType === 'Adapt' && activeTab === 'image' && (
              <p className="text-[9px] text-indigo-500 font-bold bg-indigo-50 dark:bg-indigo-900/20 px-2 py-1 rounded mt-1">
                Tip: Include size in name (e.g. Graphic_1080x1080.jpg) to auto-extract.
              </p>
            )}
            <input 
              type="file" 
              ref={fileInputRef}
              onChange={(e) => handleFileUpload(e, activeTab as any)}
              className="hidden" 
              accept={activeTab === 'image' ? 'image/*' : 'application/pdf'}
              multiple={activeTab === 'image'}
            />
          </div>
        )}

        {/* File List */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {existingFiles.map(file => (
            <div key={file.id} className="relative group/file bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-hidden shadow-sm hover:shadow-md transition-all">
              <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                {file.fileType === 'image' ? (
                  <img src={file.fileUrl} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : file.fileType === 'pdf' ? (
                  <FileText size={14} className="text-red-500" />
                ) : (
                  <Link size={14} className="text-blue-500" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-bold text-slate-900 dark:text-white truncate" title={file.fileName}>
                  {file.fileType === 'link' ? file.fileUrl : file.fileName}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <p className="text-[8px] text-slate-400 truncate">
                    By {file.uploadedByName}
                  </p>
                  {file.fileType === 'image' && (
                    <div className="flex items-center gap-1">
                      <span className="text-[8px] text-slate-300">•</span>
                      <input 
                        type="text"
                        value={editingDimensions[file.id] ?? (file.dimensions || '')}
                        onChange={(e) => setEditingDimensions(prev => ({ ...prev, [file.id]: e.target.value }))}
                        onBlur={(e) => {
                          if (e.target.value !== file.dimensions) {
                            updateDimensions(file.id, e.target.value);
                          }
                        }}
                        placeholder="Size (e.g. 1080x1080)"
                        className="bg-transparent border-none p-0 text-[8px] font-bold text-indigo-500 w-20 focus:ring-0 placeholder:text-slate-300 dark:placeholder:text-slate-700"
                      />
                    </div>
                  )}
                </div>
              </div>
              <div className="flex gap-2 transition-opacity pr-1">
                {file.fileType === 'link' ? (
                  <a 
                    href={file.fileUrl} 
                    target="_blank" 
                    rel="noopener noreferrer" 
                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors text-slate-400 hover:text-indigo-600"
                  >
                    <ExternalLink size={16} />
                  </a>
                ) : (
                  <button 
                    onClick={() => {
                      const win = window.open(file.fileUrl, '_blank');
                      if (!win) {
                        // Fallback if popup blocked
                        const link = document.createElement('a');
                        link.href = file.fileUrl;
                        link.target = '_blank';
                        link.click();
                      }
                    }} 
                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors text-slate-400 hover:text-indigo-600"
                  >
                    <ExternalLink size={16} />
                  </button>
                )}
                {(user.role === UserRole.ADMIN || user.role === UserRole.TEAM_LEADER || user.id === file.uploadedBy) && (
                  <button 
                    onClick={() => handleDeleteFile(file)} 
                    className={cn(
                      "p-2 rounded-lg transition-all",
                      deleteConfirmId === file.id 
                        ? "bg-red-500 text-white animate-pulse" 
                        : "text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10"
                    )}
                    title={deleteConfirmId === file.id ? "Click again to confirm" : "Delete file"}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        
        {existingFiles.length === 0 && (
          <p className="text-[10px] text-center text-slate-400 font-medium italic">No files uploaded yet. Select images, PDF or use link.</p>
        )}
        
        {activeTab === 'link' && (
          <p className="text-[10px] text-center text-slate-400 font-medium bg-white dark:bg-slate-900/50 py-2 rounded-lg border border-slate-100 dark:border-slate-800/50">
            Helper: Use link if file size is large (Drive, Figma, YouTube etc).
          </p>
        )}
      </div>
    </div>
  );
}
