-- 会话撤下与恢复都更新 archived_at，问答原记录保留。
CREATE TRIGGER conversations_archive_audit
  AFTER UPDATE OF archived_at ON conversations
  FOR EACH ROW WHEN (OLD.archived_at IS DISTINCT FROM NEW.archived_at)
  EXECUTE FUNCTION fn_audit_row();
