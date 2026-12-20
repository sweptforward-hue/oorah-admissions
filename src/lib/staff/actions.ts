'use server'

import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase/server'
import { getCurrentUser, requireAdminRole } from '@/lib/auth/authorization'
import { revalidatePath } from 'next/cache'
import { StaffItem } from '@/types/staff'

export type { StaffItem }

async function requireStaffRole() {
  const user = await getCurrentUser()
  if (!user || user.active === false) {
    throw new Error('Unauthorized: Authentication required')
  }
  if (user.role !== 'admin' && user.role !== 'staff') {
    throw new Error('Unauthorized: Staff or admin role required')
  }
  return user
}

function mapStaffRecord(s: Record<string, unknown>): StaffItem {
  const firstName = String(s.first_name || '')
  const lastName = String(s.last_name || '')
  return {
    id: String(s.id),
    application_number: String(s.application_number || `STF-${String(s.id).slice(0, 5)}`),
    first_name: firstName,
    last_name: lastName,
    name: String(s.name || `${firstName} ${lastName}`.trim() || 'Staff Member'),
    email: s.email ? String(s.email) : null,
    phone: s.phone ? String(s.phone) : null,
    role_title: String(s.role_title || 'Counselor'),
    department: String(s.department || 'Camp Operations'),
    status: String(s.status || 'Active'),
    session: s.session ? String(s.session) : 'All Sessions',
    year: Number(s.year || new Date().getFullYear()),
    bunk_assignment: s.bunk_assignment ? String(s.bunk_assignment) : null,
    notes: s.notes ? String(s.notes) : null,
    created_at: String(s.created_at || ''),
    updated_at: String(s.updated_at || ''),
  }
}

export async function getStaffRoster(filter?: { session?: string; search?: string }): Promise<StaffItem[]> {
  await requireStaffRole()
  const supabase = await createServerSupabaseClient()
  let query = supabase.from('staff').select('*').order('created_at', { ascending: false })

  if (filter?.session && filter.session !== 'All' && filter.session !== 'All Sessions') {
    query = query.or(`session.eq.${filter.session},session.eq.All Sessions`)
  }

  if (filter?.search && filter.search.trim()) {
    const term = `%${filter.search.trim()}%`
    query = query.or(
      `first_name.ilike.${term},last_name.ilike.${term},name.ilike.${term},email.ilike.${term},application_number.ilike.${term},role_title.ilike.${term},bunk_assignment.ilike.${term}`
    )
  }

  const { data, error } = await query

  if (error) {
    throw new Error(`Failed to fetch staff roster: ${error.message}`)
  }

  return (data || []).map((s: Record<string, unknown>) => mapStaffRecord(s))
}

export async function getStaffMember(id: string): Promise<StaffItem | null> {
  await requireStaffRole()
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase.from('staff').select('*').eq('id', id).maybeSingle()

  if (error) {
    throw new Error(`Failed to fetch staff member: ${error.message}`)
  }

  if (!data) {
    return null
  }

  return mapStaffRecord(data as Record<string, unknown>)
}

export async function createStaffMember(staffData: {
  first_name: string
  last_name: string
  email?: string
  phone?: string
  role_title?: string
  department?: string
  session?: string
  year?: number
  bunk_assignment?: string
  notes?: string
}) {
  try {
    const user = await requireStaffRole()

    if (!staffData.first_name?.trim()) {
      return { success: false, error: 'First name is required' }
    }
    if (!staffData.last_name?.trim()) {
      return { success: false, error: 'Last name is required' }
    }

    if (staffData.email && staffData.email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(staffData.email.trim())) {
        return { success: false, error: 'Please enter a valid email address' }
      }
    }

    const appNum = `STF-${Math.floor(1000 + Math.random() * 9000)}`
    const nowIso = new Date().toISOString()
    const firstName = staffData.first_name.trim()
    const lastName = staffData.last_name.trim()

    const payload = {
      application_number: appNum,
      first_name: firstName,
      last_name: lastName,
      name: `${firstName} ${lastName}`,
      email: staffData.email?.trim() || null,
      phone: staffData.phone?.trim() || null,
      role_title: staffData.role_title?.trim() || 'Counselor',
      department: staffData.department?.trim() || 'Camp Operations',
      session: staffData.session || 'Session A',
      year: staffData.year || new Date().getFullYear(),
      bunk_assignment: staffData.bunk_assignment?.trim() || null,
      notes: staffData.notes?.trim() || null,
      status: 'Active',
      created_at: nowIso,
      updated_at: nowIso,
    }

    const supabase = await createServerSupabaseClient()
    const { data, error } = await supabase.from('staff').insert(payload).select().single()

    if (error || !data?.id) {
      return { success: false, error: error?.message || 'Failed to create staff member' }
    }

    const createdRecord = mapStaffRecord(data as Record<string, unknown>)

    const { error: auditError } = await supabase.from('audit_log').insert({
      actor_id: user.id,
      action: 'CREATE_STAFF_MEMBER',
      entity_type: 'staff',
      entity_id: createdRecord.id,
      details: { name: createdRecord.name, app_number: appNum },
      created_at: nowIso,
    })

    if (auditError) {
      console.error('Failed to write CREATE_STAFF_MEMBER audit log:', auditError)
    }

    revalidatePath('/staff')
    revalidatePath('/admin/staff')
    revalidatePath('/session-a/staff')
    revalidatePath('/session-b/staff')
    return { success: true, data: createdRecord }
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message || 'Failed to create staff member' }
  }
}

export async function updateStaffMember(
  id: string,
  updates: Partial<{
    first_name: string
    last_name: string
    email: string
    phone: string
    role_title: string
    department: string
    status: string
    session: string
    year: number
    bunk_assignment: string
    notes: string
  }>
) {
  try {
    const user = await requireStaffRole()

    if (updates.email && updates.email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(updates.email.trim())) {
        return { success: false, error: 'Please enter a valid email address' }
      }
    }

    const nowIso = new Date().toISOString()
    const supabase = await createServerSupabaseClient()

    const { error } = await supabase
      .from('staff')
      .update({
        ...updates,
        updated_at: nowIso,
      })
      .eq('id', id)

    if (error) {
      return { success: false, error: error.message || 'Failed to update staff member' }
    }

    const { error: auditError } = await supabase.from('audit_log').insert({
      actor_id: user.id,
      action: 'UPDATE_STAFF_MEMBER',
      entity_type: 'staff',
      entity_id: id,
      details: updates,
      created_at: nowIso,
    })

    if (auditError) {
      console.error('Failed to write UPDATE_STAFF_MEMBER audit log:', auditError)
    }

    revalidatePath('/staff')
    revalidatePath(`/staff/${id}`)
    revalidatePath('/admin/staff')
    return { success: true }
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message || 'Failed to update staff member' }
  }
}

export async function deleteStaffMember(staffId: string) {
  try {
    const admin = await requireAdminRole()
    const adminSupabase = createAdminClient()

    const { data: staff, error: fetchError } = await adminSupabase
      .from('staff')
      .select('name, first_name, last_name, application_number, bunk_assignment, session')
      .eq('id', staffId)
      .maybeSingle()

    if (fetchError) {
      throw new Error(`Failed to look up staff member: ${fetchError.message}`)
    }

    if (!staff) {
      return { success: false, error: 'Staff member not found' }
    }

    const staffName = String(staff.name || `${staff.first_name || ''} ${staff.last_name || ''}`.trim() || staffId)
    const appNumber = String(staff.application_number || '')
    const bunkAssignment = staff.bunk_assignment ? String(staff.bunk_assignment) : null
    const sessionName = staff.session ? String(staff.session) : null

    await adminSupabase.from('bunk_assignments').delete().eq('staff_id', staffId)

    const { error: deleteError } = await adminSupabase.from('staff').delete().eq('id', staffId)
    if (deleteError) {
      throw new Error(`Failed to delete staff member: ${deleteError.message}`)
    }

    const { error: auditError } = await adminSupabase.from('audit_log').insert({
      actor_id: admin.id,
      action: 'DELETE_STAFF_MEMBER',
      entity_type: 'staff',
      entity_id: staffId,
      details: {
        staff_name: staffName,
        application_number: appNumber,
        bunk_assignment: bunkAssignment,
        session: sessionName,
      },
      created_at: new Date().toISOString(),
    })

    if (auditError) {
      console.error('Failed to write DELETE_STAFF_MEMBER audit log:', auditError)
    }

    revalidatePath('/staff')
    revalidatePath('/admin/staff')
    revalidatePath('/session-a/staff')
    revalidatePath('/session-b/staff')
    return { success: true }
  } catch (err: unknown) {
    return { success: false, error: (err as Error).message || 'Unauthorized: Admin privileges required to delete staff' }
  }
}
