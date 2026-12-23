"""Quiz, certificate, and access rules in the database.

Runs only with SUPABASE_DIRECT_URL. Use a local test database with all
migrations applied. Each test rolls back.
"""
from __future__ import annotations

import json
import os
import uuid

import pytest
import pytest_asyncio

DIRECT_URL = os.environ.get('SUPABASE_DIRECT_URL')
pytestmark = pytest.mark.skipif(not DIRECT_URL, reason='SUPABASE_DIRECT_URL is not set')
RIGHT, WRONG = 2, 0


class Academy:
    """One course and one signed-in learner."""

    def __init__(self, conn, learner: uuid.UUID, course: uuid.UUID) -> None:
        self.conn, self.learner, self.course = conn, learner, course
        self.lessons = 0

    async def add_lesson(self, questions: int = 0) -> tuple[uuid.UUID, list[uuid.UUID]]:
        self.lessons += 1
        lesson = await self.conn.fetchval(
            '''insert into lessons (course_id, slug, title, "order")
               values ($1, $2, 'Lesson', $3) returning id''',
            self.course, f'lesson-{self.lessons}', self.lessons,
        )
        ids = [
            await self.conn.fetchval(
                '''insert into quiz_questions
                     (lesson_id, question, options, correct_index, explanation, "order")
                   values ($1, 'Q', '["a","b","c","d"]', $2, 'Because', $3) returning id''',
                lesson, RIGHT, n,
            )
            for n in range(questions)
        ]
        return lesson, ids

    async def as_learner(self, sql: str, *args):
        """Run one query the way a browser session would. Returns rows."""
        async with self.conn.transaction():
            await self.conn.execute(
                "select set_config('request.jwt.claims', $1, true)",
                json.dumps({'sub': str(self.learner), 'role': 'authenticated'}),
            )
            await self.conn.execute(
                "select set_config('request.jwt.claim.sub', $1, true)", str(self.learner),
            )
            await self.conn.execute('set local role authenticated')
            rows = await self.conn.fetch(sql, *args)
            await self.conn.execute('reset role')
            return rows

    async def answer(self, lesson, question_ids, chosen=RIGHT):
        answers = [{'question_id': str(q), 'chosen_index': chosen} for q in question_ids]
        rows = await self.as_learner(
            'select * from record_quiz_attempt($1, $2::jsonb)', lesson, json.dumps(answers),
        )
        return rows[0]

    async def finish(self, lesson) -> None:
        await self.as_learner('select mark_lesson_complete($1)', lesson)

    async def has_certificate(self) -> bool:
        return await self.conn.fetchval(
            'select exists (select 1 from user_path_completion where user_id = $1)', self.learner,
        )


@pytest_asyncio.fixture
async def academy():
    import asyncpg

    conn = await asyncpg.connect(DIRECT_URL, statement_cache_size=0)
    transaction = conn.transaction()
    await transaction.start()
    learner = uuid.uuid4()
    await conn.execute("insert into auth.users (id, email) values ($1, 'l@example.com')", learner)
    course = await conn.fetchval(
        '''insert into courses (slug, title, type, "order")
           values ($1, 'Course', 'core', 1) returning id''', f'test-{learner}',
    )
    yield Academy(conn, learner, course)
    await transaction.rollback()
    await conn.close()


async def test_failed_attempt_shows_which_answers_were_wrong_but_not_the_right_ones(academy):
    lesson, questions = await academy.add_lesson(questions=5)
    answers = [
        {'question_id': str(q), 'chosen_index': RIGHT if n < 3 else WRONG}
        for n, q in enumerate(questions)
    ]
    [attempt] = await academy.as_learner(
        'select * from record_quiz_attempt($1, $2::jsonb)', lesson, json.dumps(answers),
    )
    assert (attempt['attempt_number'], attempt['score'], attempt['total'], attempt['passed']) == (
        1, 3, 5, False,
    )
    results = json.loads(attempt['results'])
    assert all(set(r) == {'question_id', 'is_correct'} for r in results)
    assert {r['question_id'] for r in results if not r['is_correct']} == {
        str(q) for q in questions[3:]
    }


async def test_passed_attempt_shows_the_answers(academy):
    lesson, questions = await academy.add_lesson(questions=5)
    await academy.answer(lesson, questions, WRONG)
    second = await academy.answer(lesson, questions)
    assert (second['attempt_number'], second['score'], second['passed']) == (2, 5, True)
    results = json.loads(second['results'])
    assert {r['question_id'] for r in results} == {str(q) for q in questions}
    assert all(
        (r['correct_index'], r['explanation'], r['is_correct']) == (RIGHT, 'Because', True)
        for r in results
    )


@pytest.mark.parametrize('column', ['correct_index', 'explanation', '*'])
@pytest.mark.parametrize('role', ['anon', 'authenticated'])
async def test_browser_roles_cannot_read_quiz_answers(academy, role, column):
    import asyncpg

    await academy.conn.execute(f'set local role {role}')
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        await academy.conn.fetch(f'select {column} from quiz_questions')


async def test_learner_can_read_the_questions(academy):
    _, questions = await academy.add_lesson(questions=2)
    rows = await academy.as_learner(
        'select id, lesson_id, question, options, "order" from quiz_questions where id = any($1)',
        questions,
    )
    assert len(rows) == 2


@pytest.mark.parametrize('pick', [
    lambda ids, other: ids[:4],                # too few
    lambda ids, other: ids[:4] + ids[:1],      # one question twice
    lambda ids, other: ids[:4] + other[:1],    # a question from another lesson
])
async def test_attempt_needs_five_different_questions_of_the_lesson(academy, pick):
    import asyncpg

    lesson, questions = await academy.add_lesson(questions=6)
    _, other = await academy.add_lesson(questions=1)
    with pytest.raises(asyncpg.RaiseError, match='wrong_questions'):
        await academy.answer(lesson, pick(questions, other))


async def test_short_quiz_needs_every_question(academy):
    lesson, questions = await academy.add_lesson(questions=3)
    assert (await academy.answer(lesson, questions))['passed'] is True


async def test_certificate_needs_every_section_quiz_passed(academy):
    first, first_quiz = await academy.add_lesson(questions=5)
    second, second_quiz = await academy.add_lesson(questions=5)
    await academy.finish(first)
    await academy.finish(second)
    assert not await academy.has_certificate(), 'reading alone must not give a certificate'
    await academy.answer(first, first_quiz)
    await academy.answer(second, second_quiz, WRONG)
    assert not await academy.has_certificate(), 'a failed quiz must not give a certificate'
    await academy.answer(second, second_quiz)
    assert await academy.has_certificate()


async def test_lesson_without_a_quiz_needs_only_reading(academy):
    lesson, _ = await academy.add_lesson()
    await academy.finish(lesson)
    assert await academy.has_certificate()


async def test_visitors_cannot_read_flag_descriptions_or_refresh_metrics(academy):
    for role in ('anon', 'authenticated'):
        assert not await academy.conn.fetchval(
            "select has_column_privilege($1, 'feature_flags', 'description', 'select')", role,
        )
        assert await academy.conn.fetchval(
            "select has_column_privilege($1, 'feature_flags', 'value', 'select')", role,
        )
        assert not await academy.conn.fetchval(
            "select has_function_privilege($1, 'refresh_user_metrics()', 'execute')", role,
        )


async def test_every_public_table_has_row_level_security(academy):
    # The job queue creates its own tables; scripts/create_queue_tables.py locks them.
    open_tables = await academy.conn.fetch(
        """select relname from pg_class
           where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
             and not relrowsecurity and relname not like 'procrastinate%'"""
    )
    assert [r['relname'] for r in open_tables] == []


async def test_member_sees_only_their_own_organization(academy):
    async def org(user) -> uuid.UUID:
        org_id = await academy.conn.fetchval(
            "insert into organizations (name) values ('Org') returning id",
        )
        await academy.conn.execute(
            'insert into organization_members (org_id, user_id) values ($1, $2)', org_id, user,
        )
        return org_id

    stranger = uuid.uuid4()
    await academy.conn.execute(
        "insert into auth.users (id, email) values ($1, 's@example.com')", stranger,
    )
    mine = await org(academy.learner)
    await org(stranger)
    rows = await academy.as_learner('select org_id from organization_members')
    assert [r['org_id'] for r in rows] == [mine]


async def test_role_lookup_works_only_for_the_caller(academy):
    stranger = uuid.uuid4()
    await academy.conn.execute(
        "insert into auth.users (id, email) values ($1, 's@example.com')", stranger,
    )
    for user in (academy.learner, stranger):
        await academy.conn.execute(
            """insert into user_profiles (user_id, role) values ($1, 'admin')
               on conflict (user_id) do update set role = 'admin'""", user,
        )
    [row] = await academy.as_learner(
        'select _user_profiles_current_role($1) as own, _user_profiles_current_role($2) as other',
        academy.learner, stranger,
    )
    assert (row['own'], row['other']) == ('admin', None)
