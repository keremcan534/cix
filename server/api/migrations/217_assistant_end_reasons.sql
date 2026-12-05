-- Asistanlık teklifi (135, agency-assistants.mjs): the person named may refuse the offer ('declined') and the owner may
-- take back one not yet answered ('withdrawn'). 058's check allowed neither, so both answers failed (a 500) and the
-- dead offer kept the agency's slot and blocked every other offer to that person (one open assignment per person).
ALTER TABLE agency_assistants DROP CONSTRAINT IF EXISTS agency_assistants_end_reason_check;
ALTER TABLE agency_assistants ADD CONSTRAINT agency_assistants_end_reason_check
  CHECK (end_reason IN ('owner', 'left', 'deleted', 'center', 'withdrawn', 'declined'));
