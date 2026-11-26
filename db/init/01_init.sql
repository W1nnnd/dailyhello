-- Runs once when the local database volume is first created.
CREATE ROLE dailyhello_app LOGIN PASSWORD 'app_pw';
CREATE DATABASE dailyhello_test OWNER owner;
