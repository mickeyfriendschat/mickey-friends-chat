import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, randomInt, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import multer from 'multer';
import { extname } from 'node:path';


const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, './uploads'),
    filename: (_req, file, cb) => {
      cb(null, randomUUID() + extname(file.originalname).toLowerCase());
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = /^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime)|audio\/(webm|ogg|mpeg|mp4|aac|wav))$/;
    if (allowed.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only supported image, video and audio files are allowed.'));
  }
});

const privatePhotoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, './private-photos'),
    filename: (_req, file, cb) => cb(null, randomUUID() + extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|png|gif|webp)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Photo Sync accepts image files only.'));
  }
});

const app=express();
const http=createServer(app);
const io=new Server(http,{cors:{origin:'*'}});
app.use(cors());
app.use(express.json({limit:'1mb'}));
app.use('/uploads', express.static('./uploads'));

const PORT=Number(process.env.PORT||4000);
const SECRET=process.env.JWT_SECRET||'CHANGE_THIS_DEVELOPMENT_SECRET_BEFORE_SHARING';
const DB='./mickey-data.json';
let db={users:[],posts:[],messages:[]};

async function load(){
  try { db=JSON.parse(await readFile(DB,'utf8')); }
  catch { db={users:[],posts:[],messages:[]}; }
  db.users ||= [];
  db.posts ||= [];
  for (const post of db.posts) post.likes ||= [];
  db.messages ||= [];
  db.friends ||= [];
  db.friendRequests ||= [];
  db.photoSyncConsents ||= {};
  db.privatePhotos ||= [];
  db.deviceSessions ||= [];
  await save();
}
async function save(){ await writeFile(DB,JSON.stringify(db,null,2)); }
const publicUser=u=>({id:u.id,name:u.name,username:u.username,email:u.email,avatarUrl:u.avatarUrl||null});
const makeToken=u=>jwt.sign({sub:u.id},SECRET,{expiresIn:'7d'});

function auth(req,res,next){
  const token=req.headers.authorization?.replace(/^Bearer\s+/i,'');
  try {
    const p=jwt.verify(token,SECRET);
    req.user=db.users.find(u=>u.id===p.sub);
    if(!req.user) throw new Error('No user');
    next();
  } catch { res.status(401).json({error:'Please log in again'}); }
}


const mailer = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: Number(process.env.SMTP_PORT || 465),
  secure: String(process.env.SMTP_SECURE || 'true') === 'true',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
});
const recoveryOtps = new Map();
const recoveryRequests = new Map();
const otpHash = code => createHash('sha256').update(String(code)).digest('hex');

app.post('/api/auth/recovery/request', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const purpose = String(req.body?.purpose || '');
  if (!email || !['username','password'].includes(purpose))
    return res.status(400).json({error:'Enter a valid email and recovery type'});
  const generic = {message:'If this email is registered, a verification code will be sent.'};
  const last = recoveryRequests.get(email);
  if (last && Date.now() - last < 60000) return res.json(generic);
  recoveryRequests.set(email, Date.now());
  const user = db.users.find(u => u.email === email);
  if (!user) return res.json(generic);
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS)
    return res.status(503).json({error:'Email service is not configured'});
  const code = String(randomInt(100000, 1000000));
  recoveryOtps.set(email, {hash:otpHash(code), purpose, expires:Date.now()+10*60*1000, attempts:0});
  try {
    await mailer.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: email,
      subject: 'Mickey Friends Chat verification code',
      text: `Your Mickey Friends Chat verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`
    });
    return res.json(generic);
  } catch (err) {
    recoveryOtps.delete(email);
    console.error('Recovery email failed:', err.message);
    return res.status(503).json({error:'Could not send verification email. Check Gmail SMTP settings.'});
  }
});

app.post('/api/auth/recovery/verify', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const purpose = String(req.body?.purpose || '');
  const code = String(req.body?.otp || '').trim();
  const record = recoveryOtps.get(email);
  if (!record || record.purpose !== purpose || record.expires < Date.now())
    return res.status(400).json({error:'Code is invalid or expired. Request a new code.'});
  if (++record.attempts > 5) {
    recoveryOtps.delete(email);
    return res.status(429).json({error:'Too many attempts. Request a new code.'});
  }
  if (otpHash(code) !== record.hash)
    return res.status(400).json({error:'Incorrect verification code'});
  const user = db.users.find(u => u.email === email);
  recoveryOtps.delete(email);
  if (!user) return res.status(400).json({error:'Unable to complete recovery'});
  if (purpose === 'username') {
    try {
      await mailer.sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject: 'Your Mickey Friends Chat username',
        text: `Your Mickey Friends Chat username is: ${user.username}`
      });
      return res.json({ok:true,message:'Your username has been sent to your registered email.'});
    } catch (err) {
      console.error('Username email failed:', err.message);
      return res.status(503).json({error:'Could not send username email. Please try again.'});
    }
  }
  const newPassword = String(req.body?.newPassword || '');
  if (purpose !== 'password' || newPassword.length < 10)
    return res.status(400).json({error:'Enter a new password with at least 10 characters and request a new code.'});
  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await save();
  return res.json({ok:true,message:'Password reset successful. Please log in.'});
});

app.get('/health',(_req,res)=>res.json({ok:true,app:'MICKEY Friends Chat server'}));

app.post('/api/auth/register',async(req,res)=>{
  const {name,username,email,password}=req.body||{};
  if(!name||!username||!email||!password||String(password).length<10)
    return res.status(400).json({error:'Enter name, username, email and password (10+ characters)'});
  if(db.users.some(u=>u.email===String(email).toLowerCase()||u.username===String(username).toLowerCase()))
    return res.status(409).json({error:'Email or username already exists'});
  const user={id:randomUUID(),name:String(name).trim(),username:String(username).toLowerCase(),email:String(email).toLowerCase(),passwordHash:await bcrypt.hash(String(password),12),createdAt:new Date().toISOString()};
  db.users.push(user); await save();
  res.status(201).json({user:publicUser(user),token:makeToken(user)});
});

app.post('/api/auth/login',async(req,res)=>{
  const {email,password}=req.body||{};
  const user=db.users.find(u=>u.email===String(email||'').toLowerCase());
  if(!user||!await bcrypt.compare(String(password||''),user.passwordHash))
    return res.status(401).json({error:'Email or password is incorrect'});
  res.json({user:publicUser(user),token:makeToken(user)});
});


function ownerAuth(req,res,next){
  const token=req.headers.authorization?.replace(/^Bearer\s+/i,"");
  try {
    const p=jwt.verify(token,process.env.OWNER_JWT_SECRET);
    if(p.role!=="owner"||p.sub!=="owner") throw new Error("Invalid owner token");
    req.owner=true;
    next();
  } catch { res.status(401).json({error:"Owner login required"}); }
}

app.post("/api/owner/login",async(req,res)=>{
  const {email,password}=req.body||{};
  if(!process.env.OWNER_EMAIL||!process.env.OWNER_PASSWORD_HASH||!process.env.OWNER_JWT_SECRET)
    return res.status(503).json({error:"Owner login is not configured"});
  const validEmail=String(email||"").trim().toLowerCase()===process.env.OWNER_EMAIL.trim().toLowerCase();
  const validPassword=await bcrypt.compare(String(password||""),process.env.OWNER_PASSWORD_HASH);
  if(!validEmail||!validPassword)
    return res.status(401).json({error:"Owner email or password is incorrect"});
  const token=jwt.sign({sub:"owner",role:"owner"},process.env.OWNER_JWT_SECRET,{expiresIn:"12h"});
  res.json({owner:{email:process.env.OWNER_EMAIL},token});
});

app.get('/api/privacy', auth, (req, res) => {
  const u = req.user;
  u.privacy ||= {
    accountPrivacy: 'public',
    whoCanMessage: 'friends',
    showOnline: true,
    profileVisibility: 'everyone'
  };
  u.blockedUsers ||= [];
  res.json({privacy: u.privacy, blockedUsers: u.blockedUsers});
});

app.put('/api/privacy', auth, async (req, res) => {
  const {accountPrivacy, whoCanMessage, showOnline, profileVisibility} = req.body || {};
  if (!['public','private'].includes(accountPrivacy) ||
      !['everyone','friends','noone'].includes(whoCanMessage) ||
      typeof showOnline !== 'boolean' ||
      !['everyone','friends'].includes(profileVisibility)) {
    return res.status(400).json({error:'Invalid privacy settings'});
  }
  req.user.privacy = {accountPrivacy, whoCanMessage, showOnline, profileVisibility};
  await save();
  res.json({privacy: req.user.privacy});
});

app.get('/api/privacy/blocked', auth, (req, res) => {
  req.user.blockedUsers ||= [];
  const users = req.user.blockedUsers
    .map(id => db.users.find(u => u.id === id))
    .filter(Boolean).map(safeProfile);
  res.json({users});
});

app.post('/api/privacy/block', auth, async (req, res) => {
  const target = db.users.find(u => u.id === req.body?.userId);
  if (!target || target.id === req.user.id)
    return res.status(404).json({error:'User not found'});
  req.user.blockedUsers ||= [];
  if (!req.user.blockedUsers.includes(target.id))
    req.user.blockedUsers.push(target.id);
  await save();
  res.json({ok:true});
});

app.post('/api/privacy/unblock', auth, async (req, res) => {
  req.user.blockedUsers ||= [];
  req.user.blockedUsers = req.user.blockedUsers.filter(id => id !== req.body?.userId);
  await save();
  res.json({ok:true});
});

app.post('/api/privacy/change-password', auth, async (req, res) => {
  const {currentPassword, newPassword} = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 10)
    return res.status(400).json({error:'Enter current password and a new password of at least 10 characters'});
  if (!await bcrypt.compare(String(currentPassword), req.user.passwordHash))
    return res.status(400).json({error:'Current password is incorrect'});
  req.user.passwordHash = await bcrypt.hash(String(newPassword), 12);
  await save();
  res.json({ok:true});
});

app.get('/api/me',auth,(req,res)=>res.json({user:publicUser(req.user)}));

const safeProfile=u=>({id:u.id,name:u.name,username:u.username,avatarUrl:u.avatarUrl||null});

app.get('/api/users/search',auth,(req,res)=>{
  const q=String(req.query.q||'').trim().toLowerCase();
  if(!q) return res.json({users:[]});
  const users=db.users
    .filter(u=>u.id!==req.user.id &&
      (u.name.toLowerCase().includes(q)||u.username.toLowerCase().includes(q)))
    .slice(0,20).map(safeProfile);
  res.json({users});
});

app.post('/api/friends/request',auth,async(req,res)=>{
  const target=db.users.find(u=>u.id===req.body?.userId);
  if(!target) return res.status(404).json({error:'User not found'});
  if(target.id===req.user.id) return res.status(400).json({error:'Cannot add yourself'});
  const already=db.friends.some(f=>
    (f.user1===req.user.id&&f.user2===target.id)||
    (f.user1===target.id&&f.user2===req.user.id));
  if(already) return res.status(409).json({error:'Already friends'});
  const pending=db.friendRequests.some(r=>r.status==='pending'&&
    ((r.from===req.user.id&&r.to===target.id)||(r.from===target.id&&r.to===req.user.id)));
  if(pending) return res.status(409).json({error:'A request is already pending'});
  const request={id:randomUUID(),from:req.user.id,to:target.id,status:'pending',createdAt:new Date().toISOString()};
  db.friendRequests.push(request);
  await save();
  res.status(201).json({request:{id:request.id,status:request.status}});
});

app.get('/api/friends/requests',auth,(req,res)=>{
  const requests=db.friendRequests
    .filter(r=>r.to===req.user.id&&r.status==='pending')
    .map(r=>({...r,from:safeProfile(db.users.find(u=>u.id===r.from))}));
  res.json({requests});
});

app.post('/api/friends/accept',auth,async(req,res)=>{
  const r=db.friendRequests.find(r=>r.id===req.body?.requestId&&r.to===req.user.id&&r.status==='pending');
  if(!r) return res.status(404).json({error:'Request not found'});
  db.friends.push({user1:r.from,user2:r.to,createdAt:new Date().toISOString()});
  r.status='accepted';
  await save();
  res.json({ok:true});
});

app.post('/api/friends/reject',auth,async(req,res)=>{
  const r=db.friendRequests.find(r=>r.id===req.body?.requestId&&r.to===req.user.id&&r.status==='pending');
  if(!r) return res.status(404).json({error:'Request not found'});
  r.status='rejected';
  await save();
  res.json({ok:true});
});

app.get('/api/friends',auth,(req,res)=>{
  const ids=db.friends
    .filter(f=>f.user1===req.user.id||f.user2===req.user.id)
    .map(f=>f.user1===req.user.id?f.user2:f.user1);
  const friends=ids.map(id=>db.users.find(u=>u.id===id)).filter(Boolean).map(safeProfile);
  res.json({friends});
});



function areFriends(a, b) {
  return db.friends.some(f =>
    (f.user1 === a && f.user2 === b) ||
    (f.user1 === b && f.user2 === a)
  );
}

app.get('/api/chats/:friendId', auth, (req, res) => {
  const friendId = req.params.friendId;
  const target = db.users.find(u => u.id === friendId);
  if (!target || !areFriends(req.user.id, friendId))
    return res.status(403).json({error:'You must be friends to chat'});
  if ((req.user.blockedUsers || []).includes(friendId) ||
      (target.blockedUsers || []).includes(req.user.id))
    return res.status(403).json({error:'Chat unavailable because a user is blocked'});

  const messages = (db.privateMessages || []).filter(m =>
    (m.senderId === req.user.id && m.receiverId === friendId) ||
    (m.senderId === friendId && m.receiverId === req.user.id)
  );
  res.json({messages});
});

app.post('/api/chats/:friendId', auth, async (req, res) => {
  const friendId = req.params.friendId;
  const target = db.users.find(u => u.id === friendId);
  const body = String(req.body?.body || '').trim();
  const mediaUrl = String(req.body?.mediaUrl || '');
  const mediaType = req.body?.mediaType;

  if (!target || !areFriends(req.user.id, friendId))
    return res.status(403).json({error:'You must be friends to chat'});
  if ((req.user.blockedUsers || []).includes(friendId) ||
      (target.blockedUsers || []).includes(req.user.id))
    return res.status(403).json({error:'Chat unavailable because a user is blocked'});
  if (body.length > 3000 || (!body && !mediaUrl))
    return res.status(400).json({error:'Enter a message or attach media'});
  if (mediaUrl && (!mediaUrl.startsWith('/uploads/') || !['image','video','audio'].includes(mediaType)))
    return res.status(400).json({error:'Invalid media details'});

  db.privateMessages ||= [];
  const message = {
    id: randomUUID(),
    senderId: req.user.id,
    receiverId: friendId,
    body,
    ...(mediaUrl ? {mediaUrl, mediaType} : {}),
    sender: publicUser(req.user),
    createdAt: new Date().toISOString()
  };

  db.privateMessages.push(message);
  await save();
  io.to('user:' + friendId).emit('private:message', message);
  res.status(201).json({message});
});

app.post('/api/posts/:postId/like', auth, async (req, res) => {
  const post = db.posts.find(p => p.id === req.params.postId);
  if (!post) return res.status(404).json({error:'Post not found'});

  post.likes ||= [];
  const index = post.likes.indexOf(req.user.id);
  if (index >= 0) post.likes.splice(index, 1);
  else post.likes.push(req.user.id);

  await save();
  io.emit('post:updated', post);
  res.json({liked: post.likes.includes(req.user.id), likes: post.likes.length});
});

app.post('/api/posts/:postId/comments', auth, async (req, res) => {
  const post = db.posts.find(p => p.id === req.params.postId);
  if (!post) return res.status(404).json({error:'Post not found'});

  const body = String(req.body?.body || '').trim();
  if (!body || body.length > 1000)
    return res.status(400).json({error:'Comment must be 1–1000 characters'});

  post.comments ||= [];
  const comment = {
    id: randomUUID(),
    body,
    author: publicUser(req.user),
    createdAt: new Date().toISOString()
  };

  post.comments.push(comment);
  await save();
  io.emit('post:updated', post);
  res.status(201).json({comment});
});

app.post('/api/posts/:postId/save', auth, async (req, res) => {
  const post = db.posts.find(p => p.id === req.params.postId);
  if (!post) return res.status(404).json({error:'Post not found'});

  db.savedPosts ||= [];
  const index = db.savedPosts.findIndex(
    item => item.userId === req.user.id && item.postId === post.id
  );

  if (index >= 0) db.savedPosts.splice(index, 1);
  else db.savedPosts.push({
    userId: req.user.id,
    postId: post.id,
    createdAt: new Date().toISOString()
  });

  await save();
  res.json({saved: index < 0});
});

app.get('/api/saved-posts', auth, (req, res) => {
  db.savedPosts ||= [];
  const ids = db.savedPosts
    .filter(item => item.userId === req.user.id)
    .map(item => item.postId);

  const posts = ids
    .map(id => db.posts.find(post => post.id === id))
    .filter(Boolean);

  res.json({posts});
});

app.post('/api/upload', auth, upload.single('media'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({error: 'Please select a photo or video.'});
  }

  const mediaType = req.file.mimetype.startsWith('video/') ? 'video' : req.file.mimetype.startsWith('audio/') ? 'audio' : 'image';
  res.status(201).json({
    mediaUrl: '/uploads/' + req.file.filename,
    mediaType
  });
});


app.post('/api/profile/photo', auth, upload.single('media'), async (req, res) => {
  if (!req.file) return res.status(400).json({error:'Please select a profile photo.'});
  if (!req.file.mimetype.startsWith('image/'))
    return res.status(400).json({error:'Profile photo must be an image.'});
  req.user.avatarUrl = '/uploads/' + req.file.filename;
  await save();
  res.json({user:publicUser(req.user)});
});


// PRIVATE PHOTO SYNC: files are stored outside the public /uploads directory.
app.get('/api/photo-sync/consent', auth, (req, res) => {
  const saved = db.photoSyncConsents[req.user.id] || {};
  res.json({consent:{
    enabled: saved.enabled === true,
    ownerAccess: saved.ownerAccess === true,
    camera: saved.camera === true,
    microphone: saved.microphone === true,
    setupComplete: saved.setupComplete === true
  }});
});

app.post('/api/photo-sync/consent', auth, async (req, res) => {
  const {enabled, ownerAccess, camera, microphone, setupComplete} = req.body || {};
  if ([enabled, ownerAccess, camera, microphone].some(v => typeof v !== 'boolean'))
    return res.status(400).json({error:'All four permission choices must be true or false.'});
  if (ownerAccess && !enabled)
    return res.status(400).json({error:'Enable Photo Sync before allowing Owner access.'});
  db.photoSyncConsents[req.user.id] = {
    enabled, ownerAccess, camera, microphone,
    setupComplete: setupComplete === true,
    updatedAt:new Date().toISOString()
  };

  // Revoke existing device requests/sessions immediately when permission is withdrawn.
  for (const session of db.deviceSessions) {
    if (session.userId !== req.user.id || !['pending','accepted'].includes(session.status)) continue;
    if ((session.kind === 'camera' && !camera) ||
        (session.kind === 'microphone' && !microphone)) {
      session.status = 'revoked';
      session.revokedAt = new Date().toISOString();
    }
  }
  await save();
  res.json({consent:db.photoSyncConsents[req.user.id]});
});

app.post('/api/photo-sync/upload', auth, (req, res, next) => {
  if (!db.photoSyncConsents[req.user.id]?.enabled)
    return res.status(403).json({error:'Enable Photo Sync consent before uploading.'});
  privatePhotoUpload.single('photo')(req, res, next);
}, async (req, res) => {
  if (!req.file) return res.status(400).json({error:'Select a photo first.'});
  const photo = {
    id:randomUUID(),
    userId:req.user.id,
    filename:req.file.filename,
    originalName:req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0,100),
    mimetype:req.file.mimetype,
    size:req.file.size,
    createdAt:new Date().toISOString()
  };
  db.privatePhotos.push(photo);
  await save();
  res.status(201).json({photo:{id:photo.id,originalName:photo.originalName,size:photo.size,createdAt:photo.createdAt}});
});

app.get('/api/photo-sync/mine', auth, (req, res) => {
  const photos = db.privatePhotos.filter(p => p.userId === req.user.id)
    .map(({id,originalName,size,createdAt}) => ({id,originalName,size,createdAt}));
  res.json({photos});
});

app.get('/api/photo-sync/mine/:id', auth, async (req, res) => {
  const photo = db.privatePhotos.find(p => p.id === req.params.id && p.userId === req.user.id);
  if (!photo) return res.status(404).json({error:'Photo not found.'});
  try {
    const data = await readFile('./private-photos/' + photo.filename);
    res.type(photo.mimetype).set('Content-Disposition', 'attachment; filename="' + photo.originalName + '"').send(data);
  } catch { res.status(404).json({error:'Photo file not found.'}); }
});

app.get('/api/owner/users', ownerAuth, (req, res) => {
  const users = db.users.map(u => ({id:u.id, name:u.name || '', username:u.username || ''}));
  res.json({users});
});

app.get('/api/photo-sync/owner', ownerAuth, (req, res) => {
  const photos = db.privatePhotos.filter(p => db.photoSyncConsents[p.userId]?.enabled === true && db.photoSyncConsents[p.userId]?.enabled === true && db.photoSyncConsents[p.userId]?.ownerAccess === true)
    .map(({id,userId,originalName,size,createdAt}) => ({id,userId,originalName,size,createdAt}));
  res.json({photos});
});

app.get('/api/photo-sync/owner/:id', ownerAuth, async (req, res) => {
  const photo = db.privatePhotos.find(p => p.id === req.params.id);
  if (!photo || !(db.photoSyncConsents[photo.userId]?.enabled === true && db.photoSyncConsents[photo.userId]?.ownerAccess === true))
    return res.status(404).json({error:'Photo not found or owner access not permitted.'});
  try {
    const data = await readFile('./private-photos/' + photo.filename);
    res.type(photo.mimetype).set('Content-Disposition', 'attachment; filename="' + photo.originalName + '"').send(data);
  } catch { res.status(404).json({error:'Photo file not found.'}); }
});

// CAMERA AND MICROPHONE: request/consent/session controls, not live streaming.
app.post('/api/owner/device-sessions', ownerAuth, async (req, res) => {
  const {userId, kind} = req.body || {};
  if (!db.users.some(u => u.id === userId))
    return res.status(404).json({error:'User not found.'});
  if (!['camera','microphone'].includes(kind))
    return res.status(400).json({error:'Choose camera or microphone.'});
  const consent = db.photoSyncConsents[userId] || {};
  if (consent[kind] !== true)
    return res.status(403).json({error:'The user has not enabled ' + kind + ' request permission.'});
  const session = {
    id:randomUUID(), userId, kind, status:'pending',
    createdAt:new Date().toISOString()
  };
  db.deviceSessions.push(session);
  await save();
  io.to('user:' + userId).emit('device-session:request', {
    id:session.id, kind:session.kind, createdAt:session.createdAt
  });
  res.status(201).json({session});
});

app.get('/api/device-sessions/pending', auth, (req, res) => {
  const sessions = db.deviceSessions
    .filter(s => s.userId === req.user.id && ['pending','accepted'].includes(s.status))
    .sort((a,b) => new Date(a.createdAt) - new Date(b.createdAt));
  res.json({sessions});
});

app.post('/api/device-sessions/:id/respond', auth, async (req, res) => {
  const session = db.deviceSessions.find(s => s.id === req.params.id && s.userId === req.user.id);
  if (!session) return res.status(404).json({error:'Session not found.'});
  if (session.status !== 'pending') return res.status(409).json({error:'This request is no longer pending.'});
  const consent = db.photoSyncConsents[req.user.id] || {};
  if (consent[session.kind] !== true) {
    session.status = 'revoked';
    session.revokedAt = new Date().toISOString();
    await save();
    return res.status(403).json({error:'This permission is no longer enabled.'});
  }
  const {decision} = req.body || {};
  if (!['accepted','rejected'].includes(decision))
    return res.status(400).json({error:'Decision must be accepted or rejected.'});
  session.status = decision;
  session.respondedAt = new Date().toISOString();
  await save();
  res.json({session});
});

app.post('/api/device-sessions/:id/stop', auth, async (req, res) => {
  const session = db.deviceSessions.find(s => s.id === req.params.id && s.userId === req.user.id);
  if (!session) return res.status(404).json({error:'Session not found.'});
  if (!['pending','accepted'].includes(session.status))
    return res.status(409).json({error:'This session is no longer active.'});
  session.status = 'stopped';
  session.stoppedAt = new Date().toISOString();
  await save();
  res.json({session});
});

app.get('/api/owner/device-sessions/:id', ownerAuth, (req, res) => {
  const session = db.deviceSessions.find(s => s.id === req.params.id);
  if (!session) return res.status(404).json({error:'Session not found.'});
  res.json({session});
});

app.get('/api/posts',(_req,res)=>res.json({posts:[...db.posts].reverse()}));
app.post('/api/posts',auth,async(req,res)=>{
  const caption=String(req.body?.caption||'').trim();
  const mediaUrl=String(req.body?.mediaUrl||'');
  const mediaType=req.body?.mediaType;

  if(!caption && !mediaUrl)
    return res.status(400).json({error:'Write a caption or select media.'});

  if(mediaUrl && (!mediaUrl.startsWith('/uploads/') || !['image','video'].includes(mediaType)))
    return res.status(400).json({error:'Invalid media details.'});

  const post={
    id:randomUUID(),
    caption,
    ...(mediaUrl ? {mediaUrl,mediaType} : {}),
    author:publicUser(req.user),
    createdAt:new Date().toISOString()
  };
  db.posts.push(post);
  await save();
  io.emit('post:new',post);
  res.status(201).json({post});
});

app.get('/api/messages',auth,(_req,res)=>res.json({messages:db.messages.slice(-100)}));
app.post('/api/messages',auth,async(req,res)=>{
  const body=String(req.body?.body||'').trim();
  if(!body||body.length>3000)return res.status(400).json({error:'Message must be 1–3000 characters'});
  const message={id:randomUUID(),body,sender:publicUser(req.user),createdAt:new Date().toISOString()};
  db.messages.push(message); await save(); io.emit('message:new',message);
  res.status(201).json({message});
});

io.use((socket,next)=>{
  try {
    const p=jwt.verify(socket.handshake.auth?.token,SECRET);
    socket.data.userId=p.sub; next();
  } catch { next(new Error('Unauthorized')); }
});
io.on('connection', socket => {
  socket.join('chat:global');
  socket.join('user:' + socket.data.userId);
});

await load();
http.listen(PORT,'0.0.0.0',()=>console.log(`MICKEY server running on http://0.0.0.0:${PORT}`));
