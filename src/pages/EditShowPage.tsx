import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { db } from '../db/db'
import { updateShow } from '../db/repositories'
import { ShowForm } from '../components/ShowForm'
import { useToast } from '../components/Toast'
import { rememberShow, useCachedShow } from '../lib/liveCache'

export default function EditShowPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const show = useCachedShow(id)

  if (!id) return <Navigate to="/shows" replace />
  if (show === undefined) {
    return (
      <div className="page" aria-busy="true">
        <p className="muted">读取中…</p>
      </div>
    )
  }
  if (show === null) {
    return (
      <div className="page">
        <p className="muted">记录不存在或已删除。</p>
      </div>
    )
  }

  return (
    <ShowForm
      mode="edit"
      initial={show}
      onSave={async (payload, opts) => {
        await updateShow(id, payload, opts)
        const updated = await db.shows.get(id)
        if (updated) rememberShow(updated)
        toast.push('success', '记录已更新')
        navigate(`/shows/${id}`, { replace: true })
      }}
      onCancel={() => navigate(-1)}
    />
  )
}
