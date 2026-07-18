'use client';
import { useState, useEffect, useRef } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api';
const WS_URL = process.env.NEXT_PUBLIC_WS_URL || 'ws://localhost:8000/ws';

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [usernameInput, setUsernameInput] = useState('');
  
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConv, setActiveConv] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const [ws, setWs] = useState<WebSocket | null>(null);
  
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [showNewChat, setShowNewChat] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [typingState, setTypingState] = useState<Record<number, number[]>>({}); 
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedUsers, setSelectedUsers] = useState<number[]>([]);
  
  const [showGroupDetails, setShowGroupDetails] = useState(false);
  const [groupMembers, setGroupMembers] = useState<any[]>([]);
  const [toasts, setToasts] = useState<{id: number, text: string}[]>([]);
  const [selectedMessageId, setSelectedMessageId] = useState<number | null>(null);
  const [receipts, setReceipts] = useState<{delivered: any[], read: any[]} | null>(null);
  
  const [loginError, setLoginError] = useState('');
  const [groupError, setGroupError] = useState('');
  
  const [isDarkMode, setIsDarkMode] = useState(false);
  const activeConvRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<any>(null);

  useEffect(() => {
     const savedMode = localStorage.getItem('signal_theme');
     if (savedMode) setIsDarkMode(savedMode === 'dark');
     else setIsDarkMode(window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);

  useEffect(() => {
     if (isDarkMode) {
        document.body.classList.add('dark-theme');
        document.body.classList.remove('light-theme');
        localStorage.setItem('signal_theme', 'dark');
     } else {
        document.body.classList.add('light-theme');
        document.body.classList.remove('dark-theme');
        localStorage.setItem('signal_theme', 'light');
     }
  }, [isDarkMode]);

  useEffect(() => {
    activeConvRef.current = activeConv;
  }, [activeConv]);

  const showToast = (msg: string) => {
     const newToast = { id: Date.now(), text: msg };
     setToasts(prev => [...prev, newToast]);
     setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== newToast.id));
     }, 3000);
  };

  useEffect(() => {
    const savedUser = localStorage.getItem('signal_user');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        if (parsed && parsed.id) {
          setUser(parsed);
        } else {
          localStorage.removeItem('signal_user');
        }
      } catch(e) {
        localStorage.removeItem('signal_user');
      }
    }
  }, []);

  useEffect(() => {
    if (user && user.id) {
      fetchConversations();
      fetchAllUsers();
      
      const socket = new WebSocket(`${WS_URL}/${user.id}`);
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        
        if (data.type === 'chat') {
          if (data.sender_id !== user.id) {
             socket.send(JSON.stringify({ type: 'delivered', message_id: data.id }));
          }
          
          setMessages(prev => {
            if (!prev.find(m => m.id === data.id)) {
              return [...prev, data];
            }
            return prev;
          });
          fetchConversations();
          
          if (activeConvRef.current && activeConvRef.current.id === data.conversation_id) {
             socket.send(JSON.stringify({ type: 'read', conversation_id: data.conversation_id }));
          } else if (data.sender_id !== user.id) {
             showToast(`New message: ${data.content}`);
          }
        } else if (data.type === 'typing') {
           setTypingState(prev => {
              const current = prev[data.conversation_id] || [];
              if (!current.includes(data.user_id)) {
                 return { ...prev, [data.conversation_id]: [...current, data.user_id] };
              }
              return prev;
           });
           
           setTimeout(() => {
              setTypingState(prev => {
                 const current = prev[data.conversation_id] || [];
                 return { ...prev, [data.conversation_id]: current.filter(id => id !== data.user_id) };
               });
            }, 3000);
        } else if (data.type === 'delete') {
           setMessages(prev => prev.map(m => m.id === data.message_id ? { ...m, status: 'deleted', content: '' } : m));
        } else if (data.type === 'delivered') {
           setMessages(prev => prev.map(m => 
              (m.id === data.message_id && m.status === 'sent') ? { ...m, status: 'delivered' } : m
           ));
        } else if (data.type === 'read') {
           setMessages(prev => prev.map(m => 
              (m.conversation_id === data.conversation_id && m.status !== 'read') ? { ...m, status: 'read' } : m
           ));
           fetchConversations();
        }
      };
      setWs(socket);
      
      return () => socket.close();
    }
  }, [user]);

  useEffect(() => {
    if (activeConv) {
      fetchMessages(activeConv.id);
      setShowGroupDetails(false);
    }
  }, [activeConv]);

  useEffect(() => {
     if (activeConv && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'read', conversation_id: activeConv.id }));
        setConversations(prev => prev.map(c => c.id === activeConv.id ? { ...c, unread_count: 0 } : c));
     }
  }, [activeConv, ws]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, showGroupDetails]);

  const handleLogin = async () => {
    if (!usernameInput.trim()) {
      setLoginError('Please enter a username to continue.');
      return;
    }
    setLoginError('');
    try {
      const res = await fetch(`${API_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameInput })
      });
      const data = await res.json();
      setUser(data);
      localStorage.setItem('signal_user', JSON.stringify(data));
    } catch (e) {
      console.error('Login failed', e);
      setLoginError('Network error. Failed to login.');
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('signal_user');
    if (ws) ws.close();
  };

  const fetchConversations = async () => {
    if (!user || !user.id) return;
    try {
      const res = await fetch(`${API_URL}/conversations?user_id=${user.id}`);
      const data = await res.json();
      if (Array.isArray(data)) {
         setConversations(data);
      } else {
         console.error('Invalid conversations data:', data);
      }
    } catch (e) {
      console.error('Failed to fetch conversations', e);
      showToast('Failed to load conversations.');
    }
  };

  const fetchAllUsers = async () => {
    try {
      const res = await fetch(`${API_URL}/users`);
      const data = await res.json();
      if (Array.isArray(data)) {
         setAllUsers(data.filter((u: any) => u.id !== user?.id));
      } else {
         console.error('Invalid users data:', data);
      }
    } catch (e) {
      console.error('Failed to fetch users', e);
      showToast('Failed to load contacts.');
    }
  };

  const fetchMessages = async (convId: number) => {
    try {
      const res = await fetch(`${API_URL}/conversations/${convId}/messages`);
      const data = await res.json();
      setMessages(data);
    } catch (e) {
      console.error('Failed to fetch messages', e);
      showToast('Failed to load messages.');
    }
  };

  const handleMessageClick = async (msg: any) => {
     if (msg.sender_id !== user.id || msg.status === 'deleted') return;
     setSelectedMessageId(msg.id);
     setReceipts(null);
     try {
       const res = await fetch(`${API_URL}/messages/${msg.id}/receipts`);
       const data = await res.json();
       setReceipts(data);
     } catch(e) {
       console.error("Failed to fetch receipts", e);
     }
  };

  const startConversation = async (participantId: number) => {
    try {
      const res = await fetch(`${API_URL}/conversations?user_id=${user.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participant_id: participantId })
      });
      const data = await res.json();
      await fetchConversations();
      setShowNewChat(false);
      
      const newConv = await fetch(`${API_URL}/conversations?user_id=${user.id}`).then(r => r.json());
      const conv = newConv.find((c: any) => c.id === data.id);
      if (conv) setActiveConv(conv);
    } catch (e) {
      console.error('Failed to start conversation', e);
      showToast('Failed to start conversation.');
    }
  };
  
  const createGroup = async () => {
     if (!groupName.trim()) {
       setGroupError('Please enter a group name.');
       return;
     }
     if (selectedUsers.length === 0) {
       setGroupError('Please select at least one member.');
       return;
     }
     setGroupError('');
     try {
       const res = await fetch(`${API_URL}/groups?user_id=${user.id}`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ name: groupName, participant_ids: selectedUsers })
       });
       const data = await res.json();
       await fetchConversations();
       setShowGroupModal(false);
       setGroupName('');
       setSelectedUsers([]);
       
       const newConv = await fetch(`${API_URL}/conversations?user_id=${user.id}`).then(r => r.json());
       const conv = newConv.find((c: any) => c.id === data.id);
       if (conv) setActiveConv(conv);
     } catch (e) {
       console.error('Failed to create group', e);
       setGroupError('Network error. Failed to create group.');
     }
  };

  const fetchGroupMembers = async (convId: number) => {
     try {
       const res = await fetch(`${API_URL}/groups/${convId}/members`);
       const data = await res.json();
       setGroupMembers(data);
     } catch (e) { 
       console.error(e); 
       showToast('Failed to fetch group members.');
     }
  };

  const addGroupMember = async (convId: number, userId: number) => {
     try {
        await fetch(`${API_URL}/groups/${convId}/members?requester_id=${user.id}`, {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ user_id: userId })
        });
        fetchGroupMembers(convId);
     } catch (e) { 
        console.error(e); 
        showToast('Failed to add member.');
     }
  };

  const removeGroupMember = async (convId: number, userId: number) => {
     try {
        await fetch(`${API_URL}/groups/${convId}/members/${userId}?requester_id=${user.id}`, { method: 'DELETE' });
        if (userId === user.id) {
           setActiveConv(null);
           fetchConversations();
        } else {
           fetchGroupMembers(convId);
        }
     } catch (e) { 
        console.error(e); 
        showToast('Failed to remove member.');
     }
  };

  const deleteMessage = async (msgId: number) => {
     try {
        await fetch(`${API_URL}/messages/${msgId}?requester_id=${user.id}`, { method: 'DELETE' });
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, status: 'deleted', content: '' } : m));
     } catch(e) {
        showToast('Failed to delete message.');
     }
  };

  const sendMessage = async () => {
    if (!messageInput.trim() || !activeConv || !ws) return;
    
    ws.send(JSON.stringify({
      type: 'chat',
      conversation_id: activeConv.id,
      content: messageInput
    }));
    
    setMessageInput('');
  };
  
  const handleTyping = (e: any) => {
     setMessageInput(e.target.value);
     if (ws && activeConv) {
        if (!typingTimeoutRef.current) {
           ws.send(JSON.stringify({ type: 'typing', conversation_id: activeConv.id }));
           typingTimeoutRef.current = setTimeout(() => {
              typingTimeoutRef.current = null;
           }, 2000);
        }
     }
  };
  
  const handlePlaceholder = (feature: string) => {
     alert(`Coming Soon - Mocked Section: ${feature}`);
  };

  if (!user) {
    return (
      <div className="login-container">
        <div className="login-box">
          <div className="login-title">Signal Clone</div>
          <input 
            className="login-input" 
            placeholder="Enter a username to login" 
            value={usernameInput} 
            onChange={e => { setUsernameInput(e.target.value); setLoginError(''); }}
            onKeyDown={e => e.key === 'Enter' && handleLogin()}
          />
          {loginError && <div style={{color: '#ff4d4f', fontSize: '0.85rem', marginBottom: '12px', textAlign: 'center'}}>{loginError}</div>}
          <button className="login-btn" onClick={handleLogin}>Continue</button>
        </div>
      </div>
    );
  }

  const filteredConversations = conversations.filter(c => (c.name || 'Group Chat').toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredUsers = allUsers.filter(u => u.display_name.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="app-container">
      {/* Toast Notifications */}
      <div className="toast-container">
        {toasts.map(t => (
           <div key={t.id} className="toast">{t.text}</div>
        ))}
      </div>

      {/* Sidebar */}
      <div className="sidebar glass-panel">
        <div className="sidebar-header">
          <div style={{display: 'flex', alignItems: 'center'}}>
            <div className="avatar" style={{width: 32, height: 32, fontSize: '0.9rem'}}>{(user.display_name || 'U')[0].toUpperCase()}</div>
            <strong style={{marginLeft: 8}}>{user.display_name}</strong>
          </div>
          <div style={{display: 'flex', gap: '4px'}}>
             <button onClick={() => handlePlaceholder('Linked Devices')} className="icon-btn" title="Linked Devices">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>
             </button>
             <button onClick={() => handlePlaceholder('Stories')} className="icon-btn" title="Stories">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="14.31" y1="8" x2="20.05" y2="17.94"></line><line x1="9.69" y1="8" x2="21.17" y2="8"></line><line x1="7.38" y1="12" x2="13.12" y2="2.06"></line><line x1="9.69" y1="16" x2="3.95" y2="6.06"></line><line x1="14.31" y1="16" x2="2.83" y2="16"></line><line x1="16.62" y1="12" x2="10.88" y2="21.94"></line></svg>
             </button>
             <button onClick={() => setIsDarkMode(!isDarkMode)} className="icon-btn" title="Toggle Dark Mode">
                {isDarkMode ? (
                   <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>
                ) : (
                   <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
                )}
             </button>
             <button onClick={handleLogout} className="icon-btn" title="Logout">
                <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
             </button>
          </div>
        </div>
        
        <div style={{padding: '12px 16px'}}>
          <input className="search-bar" placeholder="Search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          <div style={{display: 'flex', gap: '8px'}}>
             <button className="action-btn" onClick={() => { setShowNewChat(!showNewChat); setShowGroupModal(false); }}>
               {showNewChat ? 'Cancel' : 'New Chat'}
             </button>
             <button className="action-btn" onClick={() => { setShowGroupModal(!showGroupModal); setShowNewChat(false); }}>
               {showGroupModal ? 'Cancel' : 'New Group'}
             </button>
          </div>
        </div>

        <div className="conversation-list">
          {showGroupModal ? (
             <div style={{padding: '16px'}}>
                <input className="search-bar" style={{border: '1px solid var(--border-color)', marginBottom: '12px'}} placeholder="Group Name" value={groupName} onChange={e => { setGroupName(e.target.value); setGroupError(''); }} />
                <div style={{fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '8px'}}>Select Members:</div>
                {filteredUsers.length === 0 ? (
                   <div style={{color: 'var(--text-secondary)', fontSize: '0.85rem', padding: '8px 0'}}>No contacts found.</div>
                ) : (
                   filteredUsers.map(u => (
                      <div key={u.id} className="conversation-item" onClick={() => {
                         setSelectedUsers(prev => prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id]);
                         setGroupError('');
                      }}>
                         <input type="checkbox" checked={selectedUsers.includes(u.id)} readOnly style={{marginRight: '12px'}} />
                         <div className="avatar">{(u.display_name || 'U')[0].toUpperCase()}</div>
                         <div className="conv-name">{u.display_name}</div>
                      </div>
                   ))
                )}
                {groupError && <div style={{color: '#ff4d4f', fontSize: '0.85rem', marginTop: '12px'}}>{groupError}</div>}
                <button className="login-btn" style={{marginTop: '16px'}} onClick={createGroup}>Create Group</button>
             </div>
          ) : showNewChat ? (
            <div>
              <div style={{padding: '8px 16px', fontSize: '0.8rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 'bold'}}>Contacts</div>
              {filteredUsers.length === 0 ? (
                 <div style={{padding: '16px', color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center'}}>No contacts found matching your search.</div>
              ) : (
                filteredUsers.map(u => (
                  <div key={u.id} className="conversation-item" onClick={() => startConversation(u.id)}>
                    <div className="avatar">{(u.display_name || 'U')[0].toUpperCase()}</div>
                    <div className="conv-details">
                      <div className="conv-name">{u.display_name}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : filteredConversations.length === 0 ? (
             <div style={{padding: '32px 16px', color: 'var(--text-secondary)', fontSize: '0.9rem', textAlign: 'center'}}>No conversations found.</div>
          ) : (
              filteredConversations.map(conv => (
              <div key={conv.id} className="conversation-item" onClick={() => setActiveConv(conv)} style={{backgroundColor: activeConv?.id === conv.id ? 'rgba(0,0,0,0.05)' : ''}}>
                <div className="avatar">{conv.name ? conv.name[0].toUpperCase() : 'G'}</div>
                <div className="conv-details">
                  <div className="conv-name" style={{fontWeight: conv.unread_count > 0 ? 'bold' : 'normal'}}>{conv.name || 'Group Chat'}</div>
                  <div className="conv-last-msg" style={{color: conv.unread_count > 0 ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: conv.unread_count > 0 ? 'bold' : 'normal'}}>{conv.last_message || 'No messages yet'}</div>
                </div>
                {conv.unread_count > 0 && (
                   <div className="unread-dot">{conv.unread_count}</div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Chat Pane */}
      <div className="chat-pane" style={{background: 'transparent'}}>
        {activeConv ? (
          <>
            <div className="chat-header" style={{justifyContent: 'space-between'}}>
              <div style={{display: 'flex', alignItems: 'center'}}>
                 <div className="avatar" style={{width: 40, height: 40}}>{activeConv.name ? activeConv.name[0].toUpperCase() : 'C'}</div>
                 <strong style={{marginLeft: 12}}>{activeConv.name || 'Chat'}</strong>
                 {activeConv.is_group === 1 && (
                    <button onClick={() => {
                        setShowGroupDetails(!showGroupDetails);
                        if (!showGroupDetails) fetchGroupMembers(activeConv.id);
                    }} style={{marginLeft: 12, background: 'none', border: '1px solid var(--border-color)', borderRadius: 12, padding: '4px 8px', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--text-primary)'}}>
                        Group Info
                    </button>
                 )}
              </div>
              <div style={{display: 'flex', gap: '8px'}}>
                 <button onClick={() => handlePlaceholder('Voice Call')} className="icon-btn" title="Voice Call">
                    <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>
                 </button>
                 <button onClick={() => handlePlaceholder('Video Call')} className="icon-btn" title="Video Call">
                    <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>
                 </button>
              </div>
            </div>
            
            {showGroupDetails && activeConv.is_group === 1 && (
               <div className="glass-card" style={{margin: '16px'}}>
                  <strong style={{fontSize: '1.1rem', color: 'var(--text-primary)', marginBottom: '16px', display: 'block'}}>Group Members</strong>
                  <div style={{display: 'flex', flexWrap: 'wrap', gap: 12}}>
                     {groupMembers.map(m => (
                        <div key={m.id} className="glass-pill">
                           <span>{m.display_name}</span>
                           {activeConv.admin_id === m.id && <span className="admin-badge">Admin</span>}
                           {user.id === activeConv.admin_id && user.id !== m.id && (
                              <button onClick={() => removeGroupMember(activeConv.id, m.id)} style={{marginLeft: 10, background: 'none', border: 'none', color: '#ff4d4f', cursor: 'pointer', fontWeight: 'bold', fontSize: '1.1rem'}}>✖</button>
                           )}
                        </div>
                     ))}
                  </div>
                  {user.id === activeConv.admin_id && (
                     <div style={{marginTop: 24}}>
                        <strong style={{fontSize: '0.95rem', color: 'var(--text-secondary)', marginBottom: '12px', display: 'block'}}>Add New Member</strong>
                        <div style={{display: 'flex', flexWrap: 'wrap', gap: 8}}>
                           {allUsers.filter(u => !groupMembers.find(gm => gm.id === u.id)).length === 0 ? (
                              <div style={{fontSize: '0.85rem', color: 'var(--text-secondary)', fontStyle: 'italic'}}>All your contacts are already in this group.</div>
                           ) : (
                              allUsers.filter(u => !groupMembers.find(gm => gm.id === u.id)).map(u => (
                                 <button key={u.id} onClick={() => addGroupMember(activeConv.id, u.id)} className="glass-pill" style={{cursor: 'pointer', borderStyle: 'dashed'}}>
                                    + {u.display_name}
                                 </button>
                              ))
                           )}
                        </div>
                     </div>
                  )}
                  <div style={{marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border-color)'}}>
                     <button onClick={() => removeGroupMember(activeConv.id, user.id)} className="btn-danger">Leave Group</button>
                  </div>
               </div>
            )}

            <div className="message-list">
              <div style={{textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-secondary)', padding: '12px 0', background: 'rgba(0,0,0,0.02)', borderRadius: 8, margin: '8px 0'}}>
                 <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="2" fill="none" style={{marginRight: 4, verticalAlign: 'middle'}}><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                 Messages and calls are end-to-end encrypted. No one outside of this chat, not even Signal Clone, can read or listen to them.
              </div>
              {messages.filter(m => m.conversation_id === activeConv.id).map(msg => {
                const isMine = msg.sender_id === user.id;
                const senderName = allUsers.find(u => u.id === msg.sender_id)?.display_name || 'Unknown';
                const isImage = msg.content && (msg.content.endsWith('.jpg') || msg.content.endsWith('.png') || msg.content.endsWith('.gif') || msg.content.endsWith('.jpeg')) && msg.content.startsWith('http');
                
                return (
                  <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isMine ? 'flex-end' : 'flex-start' }}>
                    <div 
                      className={`message-bubble ${isMine ? 'message-out' : 'message-in'}`}
                      style={{ 
                         opacity: msg.status === 'deleted' ? 0.6 : 1, 
                         fontStyle: msg.status === 'deleted' ? 'italic' : 'normal',
                         cursor: isMine && msg.status !== 'deleted' ? 'pointer' : 'default'
                      }}
                      onClick={() => handleMessageClick(msg)}
                    >
                      {activeConv.is_group === 1 && !isMine && (
                         <div style={{fontSize: '0.75rem', fontWeight: 'bold', color: 'var(--signal-blue)', marginBottom: 2}}>
                            {senderName}
                         </div>
                      )}
                      {msg.status === 'deleted' ? '🚫 This message was deleted' : (
                         isImage ? <img src={msg.content} alt="media" /> : msg.content
                      )}
                      {isMine && msg.status !== 'deleted' && (
                         <button onClick={(e) => { e.stopPropagation(); deleteMessage(msg.id); }} className="delete-btn" title="Delete for everyone">✖</button>
                      )}
                      <div className="message-time">
                        {new Date(msg.created_at + (msg.created_at.endsWith('Z') ? '' : 'Z')).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                        {isMine && msg.status !== 'deleted' && (
                           <span style={{marginLeft: 4, color: msg.status === 'read' ? '#b3d4ff' : 'inherit'}}>
                              {msg.status === 'read' ? '✓✓' : (msg.status === 'delivered' ? '✓✓' : '✓')}
                           </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {typingState[activeConv.id] && typingState[activeConv.id].length > 0 && (
                 <div className="message-bubble message-in" style={{opacity: 0.7}}>
                    Typing...
                 </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="chat-input-area">
              <input 
                className="chat-input" 
                placeholder="Send a message..." 
                value={messageInput}
                onChange={handleTyping}
                onKeyDown={e => e.key === 'Enter' && sendMessage()}
              />
              <button className="send-btn" onClick={sendMessage} disabled={!messageInput.trim()}>
                ↑
              </button>
            </div>
          </>
        ) : (
          <div style={{display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)'}}>
            Select a conversation to start messaging
          </div>
        )}
      </div>
      
      {/* Receipts Modal */}
      {selectedMessageId && (
        <div className="modal-overlay" onClick={() => setSelectedMessageId(null)}>
          <div className="modal-content glass-card" onClick={e => e.stopPropagation()} style={{maxWidth: 400}}>
             <h3 style={{marginTop: 0, marginBottom: 20}}>Message Info</h3>
             {!receipts ? (
                <div style={{textAlign: 'center', color: 'var(--text-secondary)'}}>Loading...</div>
             ) : (
                <div style={{display: 'flex', flexDirection: 'column', gap: 16}}>
                   <div>
                      <div style={{fontWeight: 'bold', color: 'var(--signal-blue)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8}}>
                         <span style={{color: '#b3d4ff'}}>✓✓</span> Read by
                      </div>
                      {receipts.read.length === 0 ? (
                         <div style={{color: 'var(--text-secondary)', fontSize: '0.85rem'}}>No one has read this yet.</div>
                      ) : (
                         receipts.read.map(u => (
                            <div key={u.id} style={{display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border-color)', fontSize: '0.85rem'}}>
                               <span>{u.display_name}</span>
                               <span style={{color: 'var(--text-secondary)'}}>{new Date(u.timestamp + (u.timestamp.endsWith('Z') ? '' : 'Z')).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                            </div>
                         ))
                      )}
                   </div>
                   
                   <div>
                      <div style={{fontWeight: 'bold', color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8}}>
                         ✓✓ Delivered to
                      </div>
                      {receipts.delivered.length === 0 ? (
                         <div style={{color: 'var(--text-secondary)', fontSize: '0.85rem'}}>No other deliveries.</div>
                      ) : (
                         receipts.delivered.map(u => (
                            <div key={u.id} style={{display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border-color)', fontSize: '0.85rem'}}>
                               <span>{u.display_name}</span>
                               <span style={{color: 'var(--text-secondary)'}}>{new Date(u.timestamp + (u.timestamp.endsWith('Z') ? '' : 'Z')).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                            </div>
                         ))
                      )}
                   </div>
                </div>
             )}
             <div style={{textAlign: 'right', marginTop: 20}}>
                <button className="btn" onClick={() => setSelectedMessageId(null)}>Close</button>
             </div>
          </div>
        </div>
      )}
      
    </div>
  );
}
