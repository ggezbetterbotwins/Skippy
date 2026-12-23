import {createRoot} from 'react-dom/client'
import {useEffect,useState} from 'react'
import {api} from './common'
import {Home} from './home'
import {RoomView} from './room'
import './app.css'
function App(){
  const [room,setRoom]=useState<State>()
  const [posts,setPosts]=useState<Post[]>([])
  const [failure,setFailure]=useState('')
  useEffect(()=>{
    const off=[
      api.onState(setRoom),
      api.onFailure(why=>{setRoom(undefined);setPosts([]);setFailure(why)}),
      api.onPost((p,removed)=>setPosts(old=>[...old.filter(x=>!removed.includes(x.sig)),p]))
    ]
    return ()=>off.forEach(f=>f())
  },[])
  async function leave(){
    await api.leave()
    setPosts([]);setRoom(undefined);setFailure('')
  }
  return <><div className="drag"/>{room?<RoomView state={room} posts={posts} leave={leave}/>:<Home failure={failure} reset={()=>setFailure('')}/>}</>
}
createRoot(document.getElementById('root')!).render(<App/>)
