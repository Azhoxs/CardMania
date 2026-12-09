-- ============================================
-- CARDMANIA - STOCKAGE DES IMAGES DE CARTES
-- ============================================
-- Bucket public en lecture (les amis voient les cartes), écriture limitée
-- au dossier de l'utilisateur connecté : <user_id>/<fichier>.jpg

INSERT INTO storage.buckets (id, name, public)
VALUES ('card-images', 'card-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

CREATE POLICY "card-images insert own folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "card-images update own folder"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "card-images delete own folder"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'card-images' AND (storage.foldername(name))[1] = auth.uid()::text);
