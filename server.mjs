import { randomInt } from 'node:crypto'
const rooms = new Map()
const handlers = {
  
  open(ws) {
    Object.assign(ws.data, {time:Date.now(), count:0})
  },
  message(ws, raw) {
    const d = ws.data
    if (Date.now()-d.time >= 1000) { d.time=Date.now(); d.count=0 }
    if (++d.count>350 || raw.length>512) return ws.close()
    if (!d.room) {
      if(d.tried)return ws.close()
      d.tried=true
      const cmd=raw.toString()
      const host=cmd==='NEW'
      if (host && rooms.size>=4) return ws.send('BUSY')
      if(!host && !/^[1-9][0-9]{7}$/.test(cmd)) return ws.close()
      let key=cmd
      if(host){
        do { key=String(randomInt(10000000,100000000)) } while(rooms.has(key))
        rooms.set(key,{key,host:ws,clients:new Map(),next:1,playing:false})
      }
      const room=rooms.get(key)
      if(!room) return ws.send('MISSING')
      if(room.playing) return ws.send('PLAYING')
      if(room.clients.size>=5 || room.next>60000) return ws.send('FULL')
      d.room=room
      d.id=host?0:room.next++
      if(!host) room.clients.set(d.id,ws)
      ws.send(key)
      return
    }
    if(typeof raw==='string' || raw.length<15) return
    const b=Buffer.from(raw), room=d.room
    if(b.readInt32LE(2)!==120623 || b.readInt32LE(6)!==Number(room.key)) return
    if(ws===room.host){
      if(b.length!==343 || (b[14]!==2 && b[14]!==3))return
      room.playing=!!b[15]
      const guest=room.clients.get(b.readUInt16LE())
      b.writeUInt16LE(0)
      if(guest?.readyState===1 && guest.bufferedAmount<32768) guest.send(b)
    } else if(b.length===40 && (b[14]===1 || b[14]===3)){
      b.writeUInt16LE(d.id)
      if(room.host.readyState===1 && room.host.bufferedAmount<32768) room.host.send(b)
    }
  },
  close(ws){
    const d=ws.data,room=d.room
    if(!room)return
    if(ws===room.host){
      rooms.delete(room.key)
      for(const guest of room.clients.values()){guest.send('CLOSED');guest.close()}
    }else{
      room.clients.delete(d.id)
      const b=Buffer.alloc(40)
      b.writeUInt16LE(d.id);b.writeInt32LE(120623,2);b.writeInt32LE(Number(room.key),6);b[14]=3
      room.host.send(b)
    }
  }
}

import {createServer} from 'node:http'
import {WebSocketServer} from 'ws'
import {readFileSync} from 'node:fs'
const page=readFileSync(new URL('index.html', import.meta.url))
const server=createServer((req,res)=>{
  if(req.url==='/health')return res.end('ok')
  if(req.url!=='/'){res.writeHead(404);return res.end()}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
  res.end(page)
})
const wss=new WebSocketServer({server,path:'/v12',maxPayload:512,perMessageDeflate:false})
wss.on('connection',(ws,req)=>{
  if(wss.clients.size>32 || req.headers.origin)return ws.terminate()
  ws.data={}
  handlers.open(ws)
  ws.on('error',()=>ws.terminate())
  ws.on('message',(data,binary)=>{
    ws.last=Date.now()
    handlers.message(ws,binary?data:data.toString())
  })
  ws.on('close',()=>handlers.close(ws))
})
setInterval(()=>{
  for(const ws of wss.clients){
    if(Date.now()-(ws.last||ws.data?.time||0)>(ws.data?.room?.host===ws ? 1800000 : 30000))ws.terminate()
  }
},5000).unref()
server.listen(Number(process.env.PORT||3000),process.env.RENDER?'0.0.0.0':'127.0.0.1',()=>console.log('READY',server.address().port))


