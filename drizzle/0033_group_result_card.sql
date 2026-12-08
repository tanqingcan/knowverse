-- A completed group keeps its card identity across revisions and class withdrawals.
-- Older groups have no recorded outcome.
ALTER TABLE study_groups ADD COLUMN result_card_id uuid;
--> statement-breakpoint
ALTER TABLE study_groups ADD CONSTRAINT study_groups_result_card_fk
  FOREIGN KEY (result_card_id) REFERENCES knowledge_cards(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE study_groups ADD CONSTRAINT study_groups_result_closed_ck
  CHECK (result_card_id IS NULL OR status = 'closed');
--> statement-breakpoint
CREATE UNIQUE INDEX study_groups_result_card_uq ON study_groups(result_card_id)
  WHERE result_card_id IS NOT NULL;
