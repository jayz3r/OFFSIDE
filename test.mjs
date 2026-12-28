import {fork} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import WS from 'ws'
const server=fork('./server.mjs',[],{silent:true,env:{...process.env,PORT:'0',RENDER:''}})
const timer=setTimeout(()=>{server.kill();process.exit(1)},10000)
try{
const port=String((await once(server.stdout,'data'))[0]).trim().split(' ')[1]
const url='127.0.0.1:'+port
assert.match(await (await fetch('http://'+url)).text(),/OFFSIDE/)
async function join(key){
 const ws=new WS('ws://'+url+'/v12');await once(ws,'open')
 const p=once(ws,'message');ws.send(key);return [ws,String((await p)[0])]
}
const [host,key]=await join('NEW')
assert.match(key,/^[1-9][0-9]{7}$/)
const guests=[]
for(let i=0;i<5;i++){const [ws,k]=await join(key);assert.equal(k,key);guests.push(ws)}
assert.equal((await join(key))[1],'FULL')
const packet=Buffer.alloc(40);packet.writeInt32LE(120623,2);packet.writeInt32LE(Number(key),6);packet[14]=1
const hp=once(host,'message');guests[2].send(packet)
const id=(await hp)[0].readUInt16LE()
assert.equal(id,3)
const state=Buffer.alloc(343);packet.copy(state);state.writeUInt16LE(id);state[14]=2;state[15]=1
const gp=once(guests[2],'message');host.send(state)
assert.equal((await gp)[0].readUInt16LE(),0)
assert.equal((await join(key))[1],'PLAYING')
const end=once(guests[0],'message');host.close()
assert.equal(String((await end)[0]),'CLOSED')
assert.equal((await join(key))[1],'MISSING')
console.log('PASS page, six seats, full, input, state, playing, close, missing')
}finally{clearTimeout(timer);server.kill()}
