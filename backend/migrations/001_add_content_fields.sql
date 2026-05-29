-- ============================================
-- 迁移: 扩展 hotspots 表字段以支持富内容展示
-- 日期: 2026-05-22
-- 说明:
--   1. published_at   - 帖子/视频原始发布时间
--   2. like_count     - 点赞数
--   3. comment_count  - 评论/回复数
--   4. share_count    - 分享/转发数
--   5. view_count     - 播放/阅读量
--   6. copyright      - 作者/UP主名称
--   7. ai_relevance   - AI 相关性分析文本
-- ============================================

ALTER TABLE hotspots ADD COLUMN published_at TEXT;
ALTER TABLE hotspots ADD COLUMN like_count INTEGER DEFAULT 0;
ALTER TABLE hotspots ADD COLUMN comment_count INTEGER DEFAULT 0;
ALTER TABLE hotspots ADD COLUMN share_count INTEGER DEFAULT 0;
ALTER TABLE hotspots ADD COLUMN view_count INTEGER DEFAULT 0;
ALTER TABLE hotspots ADD COLUMN copyright TEXT;
ALTER TABLE hotspots ADD COLUMN ai_relevance TEXT;