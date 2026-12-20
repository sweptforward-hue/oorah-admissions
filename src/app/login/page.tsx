'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { signInWithEmail, signInWithGoogleSimple } from '@/lib/firebase/client'

function getSafeNextPath(): string {
  if (typeof window === 'undefined') return '/dashboard'
  const raw = new URLSearchParams(window.location.search).get('next')
  if (!raw) return '/dashboard'
  const trimmed = raw.trim()
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\')
  ) {
    return '/dashboard'
  }
  return trimmed
}

async function createServerSession(idToken: string): Promise<void> {
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  })

  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : 'Unable to establish a secure session.'
    )
  }
}

export default function LoginPage() {
  const router = useRouter()
  const [loadingProvider, setLoadingProvider] = useState<string | null>(null)
  const [emailLoading, setEmailLoading] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const urlError = params.get('error_description') || params.get('error')
    if (urlError) {
      queueMicrotask(() => {
        setError(urlError)
      })
    }
  }, [])

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) {
      setError('Please provide both email and password.')
      return
    }

    setEmailLoading(true)
    setError(null)

    try {
      const credential = await signInWithEmail(email.trim(), password)
      const idToken = await credential.user.getIdToken()
      await createServerSession(idToken)
      const next = getSafeNextPath()
      router.push(next)
      router.refresh()
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Authentication failed. Please check your credentials.'
      setError(message)
    } finally {
      setEmailLoading(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setLoadingProvider('google')
    setError(null)

    try {
      const credential = await signInWithGoogleSimple()
      const idToken = await credential.user.getIdToken()
      await createServerSession(idToken)
      const next = getSafeNextPath()
      router.push(next)
      router.refresh()
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Google sign-in failed.'
      setError(message)
    } finally {
      setLoadingProvider(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <span className="text-4xl">🏕️</span>
          <h1 className="text-2xl font-bold text-slate-900 mt-2">Oorah Admissions Portal</h1>
          <p className="text-sm text-slate-600">Secure staff & administration access</p>
        </div>

        <Card className="shadow-md border-slate-200">
          <CardHeader className="text-center pb-4">
            <CardTitle className="text-xl">Sign In</CardTitle>
            <CardDescription>
              Sign in with your email or Google account
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Email / Password Sign In */}
            <form onSubmit={handleEmailSignIn} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">Email</label>
                <Input
                  type="email"
                  placeholder="name@oorah.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={emailLoading || loadingProvider !== null}
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">Password</label>
                <Input
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={emailLoading || loadingProvider !== null}
                  required
                />
              </div>

              <Button
                type="submit"
                className="w-full h-11 bg-slate-900 hover:bg-slate-800 text-white font-medium text-sm transition-colors shadow-sm"
                disabled={emailLoading || loadingProvider !== null}
              >
                {emailLoading ? 'Signing In...' : 'Sign In with Email'}
              </Button>
            </form>

            {/* Divider */}
            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-2 text-slate-400 font-semibold">Or continue with</span>
              </div>
            </div>

            {/* Standard Google Identity Sign In */}
            <div className="space-y-3">
              <Button
                variant="outline"
                type="button"
                className="w-full h-11 flex items-center justify-center gap-3 text-sm font-medium border-slate-300 hover:bg-slate-50 transition-colors shadow-sm"
                onClick={handleGoogleSignIn}
                disabled={loadingProvider !== null || emailLoading}
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                {loadingProvider === 'google' ? 'Connecting to Google...' : 'Sign In with Google'}
              </Button>
            </div>

            <div className="p-3 bg-slate-50 border rounded-lg text-xs text-slate-500 space-y-1">
              <div className="font-semibold text-slate-700">Google Authentication Note:</div>
              <p>
                Staff sign-in uses standard Google identity authentication (<code className="bg-slate-200 px-1 py-0.5 rounded text-slate-800">email</code>, <code className="bg-slate-200 px-1 py-0.5 rounded text-slate-800">profile</code>, <code className="bg-slate-200 px-1 py-0.5 rounded text-slate-800">openid</code>) only.
              </p>
            </div>
          </CardContent>
          <CardFooter className="justify-center border-t pt-4">
            <Link href="/help" className="text-xs text-slate-500 hover:text-slate-800">
              Need technical support or access credentials? View User Guide
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
