"use server"

import { createClient, createAdminClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"

export async function createCamper(formData: FormData) {
  const supabase = await createClient()

  const name = (formData.get("name") as string)?.trim()
  const applicationNumber = (formData.get("applicationNumber") as string)?.trim()

  if (!name || !applicationNumber) {
    return { error: "Name and Application Number are required" }
  }

  // First get the default status ID (usually 'New')
  let statusId: string | undefined
  const { data: statusData } = await supabase
    .from('statuses')
    .select('id')
    .eq('name', 'New')
    .maybeSingle()

  statusId = statusData?.id

  if (!statusId) {
    const { data: anyStatus } = await supabase
      .from('statuses')
      .select('id')
      .limit(1)
      .maybeSingle()
    statusId = anyStatus?.id
  }

  // Create the kid record in Firestore
  let createdRecord: { id: string } | null = null
  let insertError: string | null = null

  try {
    let insertResult = await supabase
      .from('kids')
      .insert([
        {
          name,
          application_number: applicationNumber,
          status_id: statusId,
          voting_open: true,
        }
      ])
      .select()
      .single()

    if (
      insertResult.error &&
      (insertResult.error.message.includes('row-level security') ||
        insertResult.error.code === '42501' ||
        insertResult.error.code === 'PGRST116')
    ) {
      const adminSupabase = createAdminClient()
      insertResult = await adminSupabase
        .from('kids')
        .insert([
          {
            name,
            application_number: applicationNumber,
            status_id: statusId,
            voting_open: true,
          }
        ])
        .select()
        .single()
    }

    if (insertResult.error) {
      insertError = insertResult.error.message
    } else if (insertResult.data?.id) {
      createdRecord = insertResult.data
    }
  } catch (err) {
    insertError = (err as Error)?.message || "Failed to create camper"
  }

  if (!createdRecord) {
    return { error: insertError || "Failed to create camper record in database" }
  }

  revalidatePath('/campers')
  revalidatePath('/admin/campers')
  redirect(`/campers/${createdRecord.id}`)
}
