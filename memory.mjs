import {readFileSync,renameSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {route} from './context.mjs'

const digest=s=>createHash('sha256').update(s).digest('hex')
const valid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)

export class Memory {
  constructor(root){
    this.path=join(root,'performance-v1.json')
    this.versions=new Map()
    this.times=new Map()
    try{
      const data=JSON.parse(readFileSync(this.path,'utf8'))
      for(const [k,v] of data.versions.slice(-64)){
        if(valid(k)&&valid(v.sha256)&&(v.hashes===null||Array.isArray(v.hashes)&&v.hashes.length<=2048&&v.hashes.every(valid)))
          this.versions.set(k,{sha256:v.sha256,hashes:v.hashes})
      }
      for(const [k,xs] of data.times.slice(-64)){
        if(valid(k)&&Array.isArray(xs))this.times.set(k,xs.filter(x=>x===null||Number.isFinite(x)&&x>0).slice(-20))
      }
    }catch(e){if(e.code!=='ENOENT')this.warning='Invalid performance cache'}
  }
  save(){
    const temp=this.path+'.'+randomUUID()
    try{
      writeFileSync(temp,JSON.stringify({versions:[...this.versions],times:[...this.times]}),{flag:'wx',mode:0o600})
      renameSync(temp,this.path)
      this.warning=undefined
    }catch{
      this.warning='Performance cache not saved'
      try{rmSync(temp,{force:true})}catch{}
    }
  }
  record(category,ms,ok){
    const key=digest(category)
    const values=this.times.get(key)??[]
    this.times.delete(key)
    if(this.times.size>=64)this.times.delete(this.times.keys().next().value)
    this.times.set(key,[...values,ok?ms:null].slice(-20))
    this.save()
  }
  recommend(task,history){
    const values=history??(task.category?this.times.get(digest(task.category)):null)??[]
    if(values.at(-1)===null)return 'local'
    return route(task,values)
  }
}

export function commandStatus(answer){
  try{
    const {status,error}=JSON.parse(answer)
    if(Number.isInteger(status)&&!error)return status
  }catch{}
  return null
}

export class Repair {
  constructor(count){
    this.count=count
    this.files=new Set()
    this.statuses=new Map()
    this.blocked=false
  }
  observe(approval,answer,index){
    if(answer==='denied'||answer==='expired'||answer==='failed or stale'||answer.startsWith('write failed'))this.blocked=true
    if(answer==='applied'){
      this.statuses.clear()
      for(const edit of approval.edits??[approval])this.files.add(edit.file)
    }
    if(approval.kind==='command')this.statuses.set(index,commandStatus(answer))
    return this.summary()
  }
  summary(){
    const remaining=Array.from({length:this.count},(_,i)=>i).filter(i=>this.statuses.get(i)!==0)
    return {edited:[...this.files],remaining,blocked:this.blocked,
      checked:!this.blocked&&this.files.size>0&&!remaining.length}
  }
}
