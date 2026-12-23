-- Turn on the training_videos_enabled flag.

update public.feature_flags
   set value = to_jsonb(true)
 where key = 'training_videos_enabled';
