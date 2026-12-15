import type {Resources} from "./resources";
type Event=import("druid:openui/webrtc").Event;
interface Peer {
  pc: RTCPeerConnection;
  events: Event[];
  children: Set<number>;
  closed:boolean;
}

export function webrtc(resources:Resources,signal:AbortSignal){
 const get=(id:number)=>resources.get<Peer>(id,"peer");
 const stream=(value:MediaStream)=>{
  const stop=()=>{value.getTracks().forEach(track=>track.stop());document.removeEventListener('visibilitychange',hide)};
  const hide=()=>{if(document.hidden)stop()};
  document.addEventListener('visibilitychange',hide);
  return resources.add("capture",{stream:value,samples:[],sampleRate:0,muted:false},stop);
 };
 const emit=(peer:Peer,event:Event)=>{
   if(peer.closed||signal.aborted)return;
   if(peer.events.length>=64){
     peer.events=[{tag:'failure',val:'Event queue overflow'}];
     peer.closed=true;
     peer.pc.close();
   } else peer.events.push(event);
 };
 const register=(peer:Peer,ch:RTCDataChannel)=>{
   ch.binaryType="arraybuffer";
   let id:number;
   try {
    id=resources.add("channel",ch,()=>{
      peer.children.delete(id);
      ch.onmessage=ch.onopen=ch.onclose=ch.onerror=null;
      ch.close();
    });
   } catch(e){ch.close();throw e}
   peer.children.add(id);
   ch.onopen=()=>emit(peer,{tag:'opened',val:id});
   ch.onclose=()=>emit(peer,{tag:'closed',val:id});
   ch.onerror=()=>emit(peer,{tag:'failure',val:'Data channel failed'});
   ch.onmessage=({data})=>{
    if(!(data instanceof ArrayBuffer)||data.byteLength>65536){
      emit(peer,{tag:'failure',val:'Expected at most 64 KiB of binary data'});
      return;
    }
    emit(peer,{tag:'message',val:{channel:id,bytes:new Uint8Array(data)}});
   };
   return id;
 };
 const confirmUse=(action:string)=>{
   if(!globalThis.isSecureContext||document.hidden||!window.confirm(action))throw Error("Permission denied");
 };
 return {
  async camera(deviceId?:string){
    confirmUse("Allow this App to capture camera video until stopped or hidden?");
    const media=await navigator.mediaDevices.getUserMedia({video:deviceId?{deviceId:{exact:deviceId}}:true,audio:false});
    if(signal.aborted||document.hidden){media.getTracks().forEach(t=>t.stop());throw Error("Session inactive")}
    return stream(media);
  },
  async connect(){
    confirmUse("Allow this App to establish a peer connection and exchange data and network addresses?");
    const pc=new RTCPeerConnection();
    const peer:Peer={pc,children:new Set(),events:[],closed:false};
    pc.onconnectionstatechange=()=>emit(peer,{tag:"state",val:pc.connectionState});
    pc.onicecandidate=({candidate})=>{if(candidate)emit(peer,{tag:"ice",val:JSON.stringify(candidate.toJSON())})};
    pc.ondatachannel=({channel})=>{
      if(peer.closed){channel.close();return}
      try{emit(peer,{tag:'channel',val:register(peer,channel)})}
      catch{emit(peer,{tag:'failure',val:'Channel limit reached'})}
    };
    pc.ontrack=({track})=>{
      if(peer.closed){track.stop();return}
      try{
        const handle=stream(new MediaStream([track]));
        emit(peer,{tag:'track',val:{handle,kind:track.kind}});
      }catch{emit(peer,{tag:'failure',val:'Track limit reached'})}
    };
    return resources.add("peer",peer,()=>{
      peer.closed=true;
      for(const id of peer.children) resources.remove(id);
      pc.onconnectionstatechange=pc.ontrack=pc.onicecandidate=pc.ondatachannel=null;
      pc.close();
      peer.events.length=0;
    });
  },
  async attach(id:number,handle:number){
    const {stream}=resources.get<{stream:MediaStream}>(handle,'capture');
    if(!stream.active)throw Error('Track ended');
    get(id).pc.addTrack(stream.getTracks()[0]!,stream);
  },
  async describe(id:number,offer:boolean){
    const {pc}=get(id);
    const description=await (offer?pc.createOffer():pc.createAnswer());
    await pc.setLocalDescription(description);
    return description.sdp!;
  },
  async accept(id:number,offer:boolean,sdp:string){
    await get(id).pc.setRemoteDescription({type:offer?'offer':'answer',sdp});
  },
  async addIce(id:number,candidate:string){await get(id).pc.addIceCandidate(JSON.parse(candidate))},
  async openChannel(id:number,label:string){
    const peer=get(id);return register(peer,peer.pc.createDataChannel(label));
  },
  async send(id:number,bytes:Uint8Array){
    const ch=resources.get<RTCDataChannel>(id,'channel');
    if(bytes.length>65536||ch.bufferedAmount+bytes.length>4194304)throw Error('Data channel backlog exceeded');
    ch.send(bytes.slice());
  },
  async poll(id:number){return get(id).events.shift()},
  async close(id:number){
    if(!['channel','peer'].includes(resources.kind(id)))throw Error('Expected peer or channel');
    resources.remove(id);
  }
 } satisfies typeof import('druid:openui/webrtc');
}
