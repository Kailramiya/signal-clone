from fastapi import FastAPI, Depends, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import List, Dict
import json
import datetime

import models
from database import engine, get_db

from sqlalchemy import text

models.Base.metadata.create_all(bind=engine)

try:
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE conversations ADD COLUMN admin_id INTEGER"))
except Exception:
    pass

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[int, WebSocket] = {}

    async def connect(self, websocket: WebSocket, user_id: int):
        await websocket.accept()
        self.active_connections[user_id] = websocket

    def disconnect(self, user_id: int):
        if user_id in self.active_connections:
            del self.active_connections[user_id]

    async def send_personal_message(self, message: str, user_id: int):
        if user_id in self.active_connections:
            await self.active_connections[user_id].send_text(message)

manager = ConnectionManager()

class LoginRequest(BaseModel):
    username: str

@app.post("/api/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.username == req.username).first()
    if not user:
        user = models.User(username=req.username, display_name=req.username)
        db.add(user)
        db.commit()
        db.refresh(user)
    return {"id": user.id, "username": user.username, "display_name": user.display_name}

@app.get("/api/users")
def get_users(db: Session = Depends(get_db)):
    return db.query(models.User).all()

class CreateConversationRequest(BaseModel):
    participant_id: int

class CreateGroupRequest(BaseModel):
    name: str
    participant_ids: List[int]

@app.post("/api/groups")
def create_group(req: CreateGroupRequest, user_id: int, db: Session = Depends(get_db)):
    conv = models.Conversation(is_group=1, name=req.name, admin_id=user_id)
    db.add(conv)
    db.commit()
    db.refresh(conv)
    
    db.add(models.GroupMember(conversation_id=conv.id, user_id=user_id))
    for pid in req.participant_ids:
        db.add(models.GroupMember(conversation_id=conv.id, user_id=pid))
    
    db.commit()
    return {"id": conv.id}

@app.post("/api/conversations")
def create_conversation(req: CreateConversationRequest, user_id: int, db: Session = Depends(get_db)):
    conversations = db.query(models.Conversation).filter(models.Conversation.is_group == 0).all()
    for conv in conversations:
        member_ids = [m.user_id for m in conv.members]
        if user_id in member_ids and req.participant_id in member_ids and len(member_ids) == 2:
            return {"id": conv.id}
    
    conv = models.Conversation(is_group=0)
    db.add(conv)
    db.commit()
    db.refresh(conv)
    
    m1 = models.GroupMember(conversation_id=conv.id, user_id=user_id)
    m2 = models.GroupMember(conversation_id=conv.id, user_id=req.participant_id)
    db.add(m1)
    db.add(m2)
    db.commit()
    return {"id": conv.id}

@app.get("/api/conversations")
def get_conversations(user_id: int, db: Session = Depends(get_db)):
    members = db.query(models.GroupMember).filter(models.GroupMember.user_id == user_id).all()
    conv_ids = [m.conversation_id for m in members]
    convs = db.query(models.Conversation).filter(models.Conversation.id.in_(conv_ids)).all()
    
    result = []
    for c in convs:
        other_members = [m.user for m in c.members if m.user_id != user_id]
        name = c.name
        if c.is_group == 0 and other_members:
            name = other_members[0].display_name
        
        last_message = db.query(models.Message).filter(models.Message.conversation_id == c.id).order_by(models.Message.created_at.desc()).first()
        
        unread_count = db.query(models.Message).filter(
            models.Message.conversation_id == c.id,
            models.Message.sender_id != user_id,
            models.Message.status != "read"
        ).count()
        
        result.append({
            "id": c.id,
            "is_group": c.is_group,
            "name": name,
            "admin_id": c.admin_id,
            "last_message": last_message.content if last_message else None,
            "updated_at": c.updated_at,
            "unread_count": unread_count
        })
    result.sort(key=lambda x: x["updated_at"] or datetime.datetime.min, reverse=True)
    return result

@app.get("/api/conversations/{conv_id}/messages")
def get_messages(conv_id: int, db: Session = Depends(get_db)):
    messages = db.query(models.Message).filter(models.Message.conversation_id == conv_id).order_by(models.Message.created_at.asc()).all()
    return messages

@app.websocket("/ws/{user_id}")
async def websocket_endpoint(websocket: WebSocket, user_id: int, db: Session = Depends(get_db)):
    await manager.connect(websocket, user_id)
    try:
        while True:
            data = await websocket.receive_text()
            msg_data = json.loads(data)
            
            msg_type = msg_data.get("type", "chat")
            conv_id = msg_data.get("conversation_id")
            
            if msg_type == "typing":
                members = db.query(models.GroupMember).filter(models.GroupMember.conversation_id == conv_id).all()
                payload = json.dumps({"type": "typing", "conversation_id": conv_id, "user_id": user_id})
                for member in members:
                    if member.user_id != user_id:
                        await manager.send_personal_message(payload, member.user_id)
                continue
                
            if msg_type == "delivered":
                msg_id = msg_data.get("message_id")
                msg = db.query(models.Message).filter(models.Message.id == msg_id).first()
                if msg:
                    existing = db.query(models.MessageReceipt).filter(
                        models.MessageReceipt.message_id == msg.id,
                        models.MessageReceipt.user_id == user_id,
                        models.MessageReceipt.status == "delivered"
                    ).first()
                    if not existing:
                        db.add(models.MessageReceipt(message_id=msg.id, user_id=user_id, status="delivered", updated_at=datetime.datetime.utcnow()))
                        if msg.status == "sent":
                            msg.status = "delivered"
                        db.commit()
                        
                        payload = json.dumps({"type": "delivered", "message_id": msg_id, "user_id": user_id})
                        await manager.send_personal_message(payload, msg.sender_id)
                continue

            if msg_type == "read":
                # Write individual read receipts
                messages = db.query(models.Message).filter(
                    models.Message.conversation_id == conv_id,
                    models.Message.sender_id != user_id
                ).all()
                for msg in messages:
                    existing = db.query(models.MessageReceipt).filter(
                        models.MessageReceipt.message_id == msg.id,
                        models.MessageReceipt.user_id == user_id,
                        models.MessageReceipt.status == "read"
                    ).first()
                    if not existing:
                        db.add(models.MessageReceipt(message_id=msg.id, user_id=user_id, status="read", updated_at=datetime.datetime.utcnow()))
                
                # Update legacy status for global fallback
                db.query(models.Message).filter(
                    models.Message.conversation_id == conv_id,
                    models.Message.sender_id != user_id,
                    models.Message.status != "read"
                ).update({"status": "read"})
                db.commit()
                
                members = db.query(models.GroupMember).filter(models.GroupMember.conversation_id == conv_id).all()
                payload = json.dumps({"type": "read", "conversation_id": conv_id, "user_id": user_id})
                for member in members:
                    await manager.send_personal_message(payload, member.user_id)
                continue
            content = msg_data.get("content")
            
            new_msg = models.Message(
                conversation_id=conv_id,
                sender_id=user_id,
                content=content,
                created_at=datetime.datetime.utcnow(),
                status="sent"
            )
            db.add(new_msg)
            
            conv = db.query(models.Conversation).filter(models.Conversation.id == conv_id).first()
            if conv:
                conv.updated_at = new_msg.created_at
                db.add(conv)
            
            db.commit()
            db.refresh(new_msg)
            
            if conv:
                members = db.query(models.GroupMember).filter(models.GroupMember.conversation_id == conv_id).all()
                payload = json.dumps({
                    "type": "chat",
                    "id": new_msg.id,
                    "conversation_id": conv_id,
                    "sender_id": user_id,
                    "content": content,
                    "created_at": new_msg.created_at.isoformat(),
                    "status": "sent"
                })
                for member in members:
                    await manager.send_personal_message(payload, member.user_id)
            
    except WebSocketDisconnect:
        manager.disconnect(user_id)

@app.get("/api/groups/{conv_id}/members")
def get_group_members(conv_id: int, db: Session = Depends(get_db)):
    members = db.query(models.GroupMember).filter(models.GroupMember.conversation_id == conv_id).all()
    return [m.user for m in members]

class AddMemberRequest(BaseModel):
    user_id: int

@app.post("/api/groups/{conv_id}/members")
def add_group_member(conv_id: int, req: AddMemberRequest, requester_id: int, db: Session = Depends(get_db)):
    conv = db.query(models.Conversation).filter(models.Conversation.id == conv_id).first()
    if not conv or conv.admin_id != requester_id:
        raise HTTPException(status_code=403, detail="Not authorized")
        
    existing = db.query(models.GroupMember).filter(
        models.GroupMember.conversation_id == conv_id, 
        models.GroupMember.user_id == req.user_id
    ).first()
    if not existing:
        db.add(models.GroupMember(conversation_id=conv_id, user_id=req.user_id))
        db.commit()
    return {"success": True}

@app.delete("/api/groups/{conv_id}/members/{user_id}")
def remove_group_member(conv_id: int, user_id: int, requester_id: int, db: Session = Depends(get_db)):
    conv = db.query(models.Conversation).filter(models.Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Not found")
    if requester_id != user_id and conv.admin_id != requester_id:
        raise HTTPException(status_code=403, detail="Not authorized")
        
    db.query(models.GroupMember).filter(
        models.GroupMember.conversation_id == conv_id, 
        models.GroupMember.user_id == user_id
    ).delete()
    db.commit()
    return {"success": True}

@app.delete("/api/messages/{msg_id}")
async def delete_message(msg_id: int, requester_id: int, db: Session = Depends(get_db)):
    msg = db.query(models.Message).filter(models.Message.id == msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.sender_id != requester_id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this message")
        
    db.query(models.Message).filter(models.Message.id == msg_id).delete()
    db.commit()
    
    members = db.query(models.GroupMember).filter(models.GroupMember.conversation_id == msg.conversation_id).all()
    payload = json.dumps({
        "type": "delete",
        "message_id": msg_id,
        "conversation_id": msg.conversation_id
    })
    for member in members:
        await manager.send_personal_message(payload, member.user_id)
        
    return {"success": True}

@app.get("/api/messages/{msg_id}/receipts")
def get_message_receipts(msg_id: int, db: Session = Depends(get_db)):
    msg = db.query(models.Message).filter(models.Message.id == msg_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")
        
    receipts = db.query(models.MessageReceipt).filter(models.MessageReceipt.message_id == msg_id).all()
    
    delivered = []
    read = []
    
    for r in receipts:
        user_info = {"id": r.user.id, "display_name": r.user.display_name, "timestamp": r.updated_at.isoformat()}
        if r.status == "read":
            read.append(user_info)
        elif r.status == "delivered":
            delivered.append(user_info)
            
    # Remove users from 'delivered' if they are already in 'read'
    read_ids = {u["id"] for u in read}
    delivered = [u for u in delivered if u["id"] not in read_ids]
            
    return {"delivered": delivered, "read": read}
