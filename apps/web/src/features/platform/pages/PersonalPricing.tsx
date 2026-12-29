import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { usePlatformAuthStore } from '@/store/platformAuth.store'
import { platformGet, platformPut } from '@/shared/lib/platform-api-client'
import { getErrorMessage } from '@/shared/lib/utils'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'

const rows = [['starter', 'Starter'], ['founder', 'Pro fundador'], ['regular', 'Pro regular']] as const
type Key = typeof rows[number][0]
type Pricing = Record<`${Key}Price` | 'founderLimit', number> & Record<`${Key}Url`, string>
const path = 'platform/personal-pricing'

export function PersonalPricing() {
  const owner = usePlatformAuthStore(s => !!s.admin && (s.admin.role ?? 'owner') === 'owner')
  const query = useQuery({
    queryKey: [path], queryFn: () => platformGet<Pricing>(path), enabled: owner,
  })
  const save = useMutation({
    mutationFn: (values: Record<string, string | number>) => platformPut(path, values),
    onSuccess: () => {
      void query.refetch()
      toast.success('Planes personales actualizados en la web y en Suscripción.')
    },
    onError: error => toast.error(getErrorMessage(error)),
  })
  if (!owner) return null
  const data = query.data
  return (
    <details className="rounded-xl border bg-white p-5">
      <summary className="cursor-pointer font-semibold">Planes personales · Precios y enlaces de PayPhone</summary>
      <p className="my-4 text-sm text-slate-600">Los cambios se publican en la landing y en Suscripción. Comprueba que cada enlace cobre el importe indicado. Las aulas fundadoras conservan el precio original. Mantén activo el enlace anterior si cambias ese precio.</p>
      {query.isError && <p role="alert">No se pudieron cargar los precios.</p>}
      {data && <form className="space-y-4" key={JSON.stringify(data)} onSubmit={event => {
        event.preventDefault()
        const values: Record<string, string | number> = {}
        new FormData(event.currentTarget).forEach((value, key) => {
          values[key] = key.endsWith('Url') ? String(value).trim() : Number(value)
        })
        save.mutate(values)
      }}>
        {rows.map(([key, label]) => (
          <fieldset key={key} className="grid gap-3 sm:grid-cols-[13rem_1fr]">
            <label className="text-sm">{label} · USD/año
              <Input type="number" step="0.01" min="0.01" required name={key+'Price'} defaultValue={data[`${key}Price`]} />
            </label>
            <label className="text-sm">Enlace de {label}
              <Input type="url" required name={key+'Url'} defaultValue={data[`${key}Url`]} />
            </label>
          </fieldset>
        ))}
        <label className="block max-w-xs text-sm">Cupos Pro fundador
          <Input type="number" required name="founderLimit" min="0" max="100000" defaultValue={data.founderLimit} />
        </label>
        <Button loading={save.isPending} type="submit">Publicar cambios</Button>
      </form>}
    </details>
  )
}
