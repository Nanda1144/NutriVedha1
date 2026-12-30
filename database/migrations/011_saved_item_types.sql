-- Member 1: saved item categories from the guide (U8). A new file, because 001 may already be applied.
-- NOT VALID keeps any rows saved under the earlier types; only new rows are checked.
ALTER TABLE user_saved_items DROP CONSTRAINT IF EXISTS user_saved_items_item_type_check;
ALTER TABLE user_saved_items ADD CONSTRAINT user_saved_items_item_type_check
  CHECK (item_type IN ('RECIPE','DIET_PLAN','REPORT','PRODUCT')) NOT VALID;
