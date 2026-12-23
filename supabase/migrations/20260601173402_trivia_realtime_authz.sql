-- Realtime access for trivia rooms. A client with a valid room code can
-- subscribe to that room's channel.

DROP POLICY IF EXISTS trivia_room_subscribe ON realtime.messages;
CREATE POLICY trivia_room_subscribe ON realtime.messages
  FOR SELECT TO anon, authenticated
  USING ( realtime.topic() LIKE 'trivia:room:%' );
