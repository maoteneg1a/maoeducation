import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BookOpen, Globe, Lock, Users, ArrowUpRight, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { apiGet, apiPut } from '@/shared/lib/api-client'
import { useAuthStore } from '@/store/auth.store'
import { useLibrary, saveResource, type Profile, type Resource, type Library } from './community'
import type { Bank } from './content'

const panel = 'rounded-2xl border bg-card p-5 space-y-4'
const heading = 'flex items-center gap-2 text-lg font-semibold'
const path = (id: string) => '/community/' + id

function Identity({ profile }: { profile: Profile }) {
  return (
    <div className="flex items-start gap-4">
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-teal-100 text-xl font-bold text-teal-900">
        {profile.displayName.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 break-words">
        <h2 className="text-xl font-bold">{profile.displayName}</h2>
        <p className="text-sm font-medium text-teal-700">{profile.subject}</p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{profile.bio}</p>
      </div>
    </div>
  )
}

function Preview({ bank }: { bank: Bank }) {
  return (
    <details className="break-words">
      <summary className="cursor-pointer font-medium">
        {bank.title} · {bank.items.length} preguntas
      </summary>
      {bank.items.map((q, i) => (
        <div key={i} className="mt-3 rounded-xl bg-muted p-3 text-sm">
          <strong>
            {i + 1}. {q.text}
          </strong>
          {q.options.map((option, j) => (
            <p key={j}>
              {'ABCD'[j]}. {option} {q.answer === j && '✓'}
            </p>
          ))}
          {q.note && <p className="mt-2 italic">{q.note}</p>}
        </div>
      ))}
    </details>
  )
}

function Directory() {
  const [search, setSearch] = useState('')
  const [q, find] = useState('')
  const list = useQuery({
    queryKey: ['community-directory', q],
    queryFn: () => apiGet<Array<Profile & { _count: { banks: number } }>>('community/profiles', { q }),
  })
  return (
    <section className="space-y-5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          find(search.trim())
        }}
      >
        <Input
          type="search"
          maxLength={80}
          placeholder="Busca por nombre o área"
          aria-label="Nombre o área"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button>Buscar</Button>
      </form>
      {list.isLoading && <p>Buscando docentes…</p>}
      {list.isError && <p>No se pudo cargar el directorio.</p>}
      {list.data?.length === 0 && <p>No hay perfiles públicos para esta búsqueda.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {list.data?.map((p) => (
          <Link key={p.publicId} className={panel + ' hover:border-teal-500'} to={path(p.publicId!)}>
            <Identity profile={p} />
            <p className="flex items-center gap-2 text-sm">
              <BookOpen size={16} />
              {p._count.banks} bancos compartidos <ArrowUpRight size={16} />
            </p>
          </Link>
        ))}
      </div>
    </section>
  )
}

function Workspace({ account, reload }: { account: Library; reload: () => Promise<unknown> }) {
  const [draft, set] = useState({
    displayName: account.displayName,
    subject: account.subject,
    bio: account.bio,
    visible: account.visible,
  })
  const [busy, lock] = useState(false)
  async function update(run: () => Promise<unknown>, message: string) {
    lock(true)
    try {
      await run()
      await reload()
      toast.success(message)
    } catch {
      toast.error('No se pudo guardar. Revisa la conexión y actualiza la página.')
    } finally {
      lock(false)
    }
  }
  function share(bank: Resource, publish: boolean) {
    if (
      publish &&
      !confirm(
        '¿Publicar este banco con sus respuestas y explicaciones en Internet? Cualquier persona podrá verlo y copiarlo. Comprueba que no incluya datos personales.',
      )
    )
      return
    void update(
      () => apiPut('community/banks/' + bank.id, { revision: bank.revision, share: publish }),
      publish ? 'Banco publicado' : 'Publicación retirada',
    )
  }
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <form
        className={panel}
        onSubmit={(e) => {
          e.preventDefault()
          if (
            account.visible &&
            !draft.visible &&
            !confirm(
              '¿Ocultar tu perfil y retirar todos tus bancos públicos? Tus originales y las copias ya guardadas por otros docentes se conservan.',
            )
          )
            return
          void update(() => apiPut('community/profile', draft), 'Perfil guardado')
        }}
      >
        <h2 className={heading}>
          {account.visible ? <Globe size={19} /> : <Lock size={19} />} Perfil{' '}
          {account.visible ? 'público' : 'privado'}
        </h2>
        <label className="block text-sm">
          Nombre visible
          <Input
            required
            maxLength={80}
            placeholder="Nombre o seudónimo"
            value={draft.displayName}
            onChange={(e) => set({ ...draft, displayName: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          Área o materias
          <Input
            maxLength={90}
            placeholder="Ej. Matemática · Básica"
            value={draft.subject}
            onChange={(e) => set({ ...draft, subject: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          Presentación
          <Textarea
            maxLength={400}
            rows={4}
            value={draft.bio}
            onChange={(e) => set({ ...draft, bio: e.target.value })}
          />
        </label>
        <label className="flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={draft.visible}
            onChange={(e) => set({ ...draft, visible: e.target.checked })}
          />
          Perfil público
        </label>
        <p className="text-sm text-muted-foreground">
          Cualquier persona podrá ver estos campos y los bancos que publiques. No incluyas datos de
          estudiantes. Tu correo y tus partidas son privados.
        </p>
        <Button disabled={busy || !draft.displayName.trim()}>Guardar perfil</Button>
        {account.visible && account.publicId && (
          <div className="flex flex-wrap items-center gap-3">
            <Link className="underline" to={path(account.publicId)}>
              Ver perfil público
            </Link>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                const url = location.origin + path(account.publicId!)
                try {
                  await navigator.clipboard.writeText(url)
                  toast.success('Enlace copiado')
                } catch {
                  prompt('Copia el enlace de tu perfil', url)
                }
              }}
            >
              <Copy size={15} /> Copiar enlace
            </Button>
          </div>
        )}
      </form>
      <section className={panel}>
        <h2 className={heading}>
          <BookOpen size={20} />
          Mis bancos · {account.banks.length}
        </h2>
        <p className="text-sm text-muted-foreground">
          Tus cambios en Play son privados hasta que publiques o actualices la copia pública.
        </p>
        {!account.visible && (
          <p className="rounded-xl bg-muted p-3 text-sm">
            Guarda un perfil público para compartir tus bancos.
          </p>
        )}
        {account.banks.map((b) => (
          <article key={b.id} className="space-y-3 border-t pt-4">
            <span className="text-xs font-semibold text-teal-700">
              {b.publishedAt
                ? 'Publicado · ' + new Date(b.publishedAt).toLocaleDateString('es-EC')
                : 'Privado'}
            </span>
            <Preview bank={b.content} />
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to="/aula/play" state={{ bankId: b.id }}>
                  Abrir en Play
                </Link>
              </Button>
              {account.visible && (
                <Button disabled={busy} onClick={() => share(b, true)}>
                  {b.publishedAt ? 'Actualizar publicación' : 'Publicar'}
                </Button>
              )}
              {b.publishedAt && (
                <Button disabled={busy} variant="outline" onClick={() => share(b, false)}>
                  Retirar
                </Button>
              )}
            </div>
          </article>
        ))}
        <Button asChild variant="outline">
          <Link to="/aula/play">Crear o importar en Play</Link>
        </Button>
      </section>
    </div>
  )
}

export function CommunityPage() {
  const account = useLibrary()
  const [browse, show] = useState(false)
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4">
      <header className="rounded-3xl bg-gradient-to-r from-slate-950 to-teal-800 p-7 text-white">
        <h1 className="text-3xl font-bold">Auleka Community</h1>
        <p className="mt-2">Comparte tus preguntas y descubre materiales de otros docentes.</p>
      </header>
      <div className="flex flex-wrap gap-2">
        <Button aria-pressed={!browse} variant={browse ? 'outline' : 'default'} onClick={() => show(false)}>
          Mi perfil y bancos
        </Button>
        <Button aria-pressed={browse} variant={browse ? 'default' : 'outline'} onClick={() => show(true)}>
          <Users size={18} />
          Explorar docentes
        </Button>
      </div>
      {browse ? (
        <Directory />
      ) : account.isError ? (
        <p>
          No se pudo cargar tu cuenta. <button onClick={() => account.refetch()}>Reintentar</button>
        </p>
      ) : account.data ? (
        <Workspace key={account.data.publicId ?? 'new'} account={account.data} reload={account.refetch} />
      ) : (
        <p>Cargando…</p>
      )}
    </main>
  )
}

export function PublicProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [busy, lock] = useState(false)
  const result = useQuery({
    queryKey: ['public-profile', id],
    queryFn: () =>
      apiGet<Profile & { banks: { id: string; published: Bank }[] }>(
        'community/profiles/' + encodeURIComponent(id!),
      ),
    retry: false,
    gcTime: 0,
  })
  const canSave = user?.roles.some((r) => ['teacher', 'admin', 'rector'].includes(r))
  async function copy(bank: Bank) {
    lock(true)
    try {
      const saved = await saveResource(bank)
      navigate('/aula/play', { state: { bankId: saved.id } })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la copia. Revisa tu sesión.')
    } finally {
      lock(false)
    }
  }
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Auleka Community</h1>
        <Link className="underline" to={canSave ? '/aula/community' : '/login'}>
          {canSave ? 'Mi comunidad' : 'Iniciar sesión'}
        </Link>
      </header>
      {result.isError ? (
        <p>Perfil no disponible.</p>
      ) : result.data ? (
        <>
          <section className={panel}>
            <Identity profile={result.data} />
          </section>
          <h2 className={heading}>Bancos compartidos · {result.data.banks.length}</h2>
          {result.data.banks.map((b) => (
            <article key={b.id} className={panel}>
              <Preview bank={b.published} />
              {canSave && (
                <Button disabled={busy} onClick={() => copy(b.published)}>
                  Guardar una copia en mi Play
                </Button>
              )}
            </article>
          ))}
        </>
      ) : (
        <p>Cargando perfil…</p>
      )}
    </main>
  )
}
