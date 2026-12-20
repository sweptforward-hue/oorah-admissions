'use client'

import { useState, useTransition } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { updateDriveFolder, testDriveConnection } from '@/lib/admin/actions'

export default function AdminStoragePage() {
  const [folderId, setFolderId] = useState('1A2B3C4D5E6F7G8H9I0J')
  const [isPending, startTransition] = useTransition()

  const handleUpdateFolder = () => {
    const newFolder = prompt('Enter new Firebase Storage Root Prefix / Bucket Path:', folderId)
    if (!newFolder || newFolder.trim() === '') return

    startTransition(async () => {
      try {
        await updateDriveFolder(newFolder.trim())
        setFolderId(newFolder.trim())
        alert('Firebase Storage root path updated and recorded in audit log.')
      } catch (err: unknown) {
        alert((err as Error).message || 'Failed to update storage path')
      }
    })
  }

  const handleTestConnection = () => {
    startTransition(async () => {
      try {
        const res = await testDriveConnection()
        alert(res.message || 'Connection verified successfully.')
      } catch (err: unknown) {
        alert((err as Error).message || 'Connection test failed')
      }
    })
  }

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-6">
      <h1 className="text-3xl font-bold text-slate-900">Firebase Storage & Camper Media</h1>
      <p className="text-sm text-slate-500">Configure Firebase Storage for camper media binaries and uploaded admissions documents</p>

      <Card>
        <CardHeader>
          <CardTitle>Firebase Storage Configuration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <div className="font-semibold text-slate-800">Root Admissions Storage Path</div>
              <div className="text-xs text-slate-500">{folderId}</div>
            </div>
            <Button variant="outline" size="sm" onClick={handleUpdateFolder} disabled={isPending}>
              Update Path
            </Button>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-slate-800">Firebase Storage Service</div>
              <div className="text-xs text-green-600 font-medium">● Connected (enhanced-victor-470022-a2)</div>
              <div className="text-xs text-slate-400 mt-0.5">Automated document & photo storage via Firebase Storage for camper media binaries</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={isPending}
              className="text-xs font-semibold"
            >
              {isPending ? 'Testing...' : 'Test & Verify Connection'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
