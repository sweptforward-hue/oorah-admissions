'use server'

import { createServerSupabaseClient } from '@/lib/supabase/server'
import { requireAdminRole } from '@/lib/auth/authorization'
import { revalidatePath } from 'next/cache'
import { verifyDriveConnection, uploadFileToDrive } from '@/lib/google/drive'
import { generateCSVString } from '@/lib/exports/csv'
import { createGoogleSpreadsheet, ExportData } from '@/lib/google/sheets'

const MASTER_ADMIN_EMAIL = 'azrielcohenca@gmail.com'

function isMasterAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === MASTER_ADMIN_EMAIL)
}

function assertNotMasterAdmin(email: string | null | undefined, action: string) {
  if (isMasterAdminEmail(email)) {
    throw new Error(`Master admin account (${MASTER_ADMIN_EMAIL}) cannot be ${action}.`)
  }
}

// VAAD Members
export async function toggleVaadMemberPermission(
  memberId: string,
  field: 'is_active' | 'can_contribute' | 'can_vote',
  value: boolean
) {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()

  // Master admin protection: prevent deactivating master admin
  if (field === 'is_active' && value === false) {
    const { data: member } = await supabase
      .from('vaad_members')
      .select('id, user_id, email')
      .eq('id', memberId)
      .maybeSingle()

    if (member) {
      assertNotMasterAdmin(member.email as string | null | undefined, 'deactivated')

      if (member.user_id) {
        const { data: userRecord } = await supabase
          .from('users')
          .select('id, email')
          .eq('id', member.user_id)
          .maybeSingle()

        assertNotMasterAdmin(userRecord?.email as string | null | undefined, 'deactivated')
      }
    }
  }

  // Determine actual column name in vaad_members table
  const updateData: Record<string, boolean | string> = {
    updated_at: new Date().toISOString()
  }

  if (field === 'is_active') {
    updateData.active = value
    updateData.is_active = value
  } else {
    updateData[field] = value
  }

  const { error } = await supabase
    .from('vaad_members')
    .update(updateData)
    .eq('id', memberId)

  if (error) {
    throw new Error(`Failed to update VAAD member permissions: ${error.message}`)
  }

  revalidatePath('/admin/vaad-members')
  return { success: true }
}

// Operational Years
export async function getYears(): Promise<Array<{ id: string; name: string; is_active: boolean; is_default: boolean; year: number }>> {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()
  let { data, error } = await supabase
    .from('years')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    const fallback = await supabase.from('years').select('*')
    data = fallback.data
    error = fallback.error
  }

  if (error) {
    throw new Error(`Failed to load years: ${error.message}`)
  }

  if (!data || data.length === 0) {
    return []
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return data.map((item: any) => {
    const yearNum = typeof item.year === 'number'
      ? item.year
      : (parseInt(String(item.name || '').replace(/\D/g, ''), 10) || new Date().getFullYear())

    return {
      id: String(item.id),
      name: item.name || `Summer ${yearNum}`,
      is_active: Boolean(item.is_active ?? item.active ?? true),
      is_default: Boolean(item.is_default ?? false),
      year: yearNum
    }
  })
}

export async function createYear(yearName: string) {
  await requireAdminRole()
  const yearNum = parseInt(yearName.replace(/\D/g, ''), 10) || new Date().getFullYear() + 1
  const formattedName = yearName.startsWith('Summer ') ? yearName : `Summer ${yearName}`
  const supabase = createServerSupabaseClient()

  const { data, error } = await supabase
    .from('years')
    .insert({
      name: formattedName,
      year: yearNum,
      is_active: true,
      is_default: false,
      created_at: new Date().toISOString()
    })
    .select()
    .single()

  if (error) {
    throw new Error(`Failed to create year: ${error.message}`)
  }

  revalidatePath('/admin/years')
  return data
}

export async function updateYear(id: string, data: { year?: number; is_active?: boolean }) {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()
  const { error } = await supabase
    .from('years')
    .update({
      ...data,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)

  if (error) {
    throw new Error(`Failed to update year: ${error.message}`)
  }

  revalidatePath('/admin/years')
  return { success: true }
}

// Camp Sessions
export async function getSessions(): Promise<Array<{ id: string; name: string; yearName: string; startDate: string; endDate: string }>> {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()
  const [{ data, error }, { data: yearsData }] = await Promise.all([
    supabase
      .from('sessions')
      .select('*')
      .order('name', { ascending: true }),
    supabase.from('years').select('id, name, year')
  ])

  if (error) {
    throw new Error(`Failed to load sessions: ${error.message}`)
  }

  if (!data || data.length === 0) {
    return []
  }

  const yearsById = new Map<string, { name?: string; year?: number }>()
  for (const yr of (yearsData || []) as Array<{ id: string; name?: string; year?: number }>) {
    yearsById.set(String(yr.id), yr)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return data.map((item: any) => {
    let yearName = ''
    const linkedYear = item.year_id ? yearsById.get(String(item.year_id)) : undefined
    if (linkedYear) {
      yearName = linkedYear.name || (linkedYear.year ? `Summer ${linkedYear.year}` : '')
    } else if (item.years) {
      yearName = item.years.name || (item.years.year ? `Summer ${item.years.year}` : '')
    } else if (item.year_name) {
      yearName = String(item.year_name)
    }

    return {
      id: String(item.id),
      name: item.name || '',
      yearName,
      startDate: item.start_date || '',
      endDate: item.end_date || ''
    }
  })
}

export async function createSession(sessionData: {
  name: string
  start_date: string
  end_date: string
}) {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase
    .from('sessions')
    .insert({
      name: sessionData.name,
      start_date: sessionData.start_date,
      end_date: sessionData.end_date,
      active: true,
      created_at: new Date().toISOString()
    })
    .select()
    .single()

  if (error) {
    throw new Error(`Failed to create session: ${error.message}`)
  }

  revalidatePath('/admin/sessions')
  return data
}

export async function updateSessionSchedule(id: string, start_date: string, end_date: string) {
  await requireAdminRole()
  const supabase = createServerSupabaseClient()
  const { error } = await supabase
    .from('sessions')
    .update({
      start_date,
      end_date,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)

  if (error) {
    throw new Error(`Failed to update session schedule: ${error.message}`)
  }

  revalidatePath('/admin/sessions')
  return { success: true }
}

// Data Exports
export async function triggerExport(exportType: 'Sheets' | 'CSV' | 'Drive Archive') {
  const actor = await requireAdminRole()
  const actorId = actor.id
  const supabase = createServerSupabaseClient()

  // 1. Fetch real application records from database
  const [{ data: kids }, { data: users }, { data: docs }, { data: votes }, { data: auditLogs }] = await Promise.all([
    supabase.from('kids').select('*').limit(100),
    supabase.from('users').select('*').limit(100),
    supabase.from('documents').select('*').limit(100),
    supabase.from('vaad_votes').select('*').limit(100),
    supabase.from('audit_log').select('*').limit(100)
  ])

  let generatedFileUrl = ''

  if (exportType === 'CSV') {
    const headers = ['ID', 'Application Number', 'Name', 'Status ID', 'Voting Open', 'Created At', 'Updated At']
    const csvContent = await generateCSVString(headers, kids || [])
    generatedFileUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(csvContent)}`
  } else if (exportType === 'Sheets') {
    const exportData: ExportData = {
      kids: kids || [],
      users: users || [],
      documents: docs || [],
      vaadVotes: votes || [],
      auditLogs: auditLogs || []
    }
    const sheetResult = await createGoogleSpreadsheet(`Oorah Admissions Export ${new Date().toISOString().substring(0, 10)}`, exportData)
    generatedFileUrl = sheetResult.spreadsheetUrl
  } else if (exportType === 'Drive Archive') {
    const headers = ['ID', 'Application Number', 'Name', 'Status ID', 'Voting Open', 'Created At', 'Updated At']
    const csvContent = await generateCSVString(headers, kids || [])
    const fileBuffer = Buffer.from(csvContent, 'utf-8')
    const driveFile = await uploadFileToDrive({
      fileBuffer,
      filename: `Admissions_Export_${Date.now()}.csv`,
      mimeType: 'text/csv'
    })
    generatedFileUrl = driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`
  }

  const { data, error } = await supabase
    .from('exports')
    .insert({
      type: exportType,
      status: 'completed',
      format: exportType === 'CSV' ? 'csv' : 'sheets',
      file_url: generatedFileUrl,
      requested_by: actorId,
      created_at: new Date().toISOString()
    })
    .select()
    .single()

  if (error) {
    throw new Error(`Failed to record export job: ${error.message}`)
  }

  await supabase.from('audit_log').insert({
    actor_id: actorId,
    action: 'DATA_EXPORT',
    entity_type: 'export_job',
    entity_id: data.id,
    details: { destination: exportType, file_url: generatedFileUrl },
    created_at: new Date().toISOString()
  })

  revalidatePath('/admin/exports')
  return { success: true, fileUrl: generatedFileUrl }
}

// Document Storage / Google Drive
export async function updateDriveFolder(folderId: string) {
  const actor = await requireAdminRole()
  const actorId = actor.id
  const supabase = createServerSupabaseClient()

  const { error } = await supabase.from('audit_log').insert({
    actor_id: actorId,
    action: 'UPDATE_STORAGE_FOLDER',
    entity_type: 'system_settings',
    details: { drive_folder_id: folderId },
    created_at: new Date().toISOString()
  })

  if (error) {
    throw new Error(`Failed to update storage folder setting: ${error.message}`)
  }

  revalidatePath('/admin/storage')
  return { success: true }
}

export async function testDriveConnection() {
  await requireAdminRole()
  return await verifyDriveConnection()
}
