import { Printer } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { Button, type ButtonProps } from './button'

type PrintPdfButtonProps = Pick<ButtonProps, 'className' | 'disabled' | 'loading' | 'onClick'>

export function PrintPdfButton({ className, disabled, loading, onClick }: PrintPdfButtonProps) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn('print:hidden', className)}
      disabled={disabled}
      loading={loading}
      onClick={onClick ?? (() => window.print())}
    >
      {!loading && <Printer className="h-4 w-4" aria-hidden />}
      Imprimir PDF
    </Button>
  )
}
